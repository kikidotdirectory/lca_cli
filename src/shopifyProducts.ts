import { styleText } from "node:util";
import type { ParsedSketch } from "./sheets.js";
import { runQuery } from "./shopify.js";
import type { ProductAssets } from "./thumbnails/index.js";
import { metafieldsSetMutation, productIdsBySku } from "./thumbnails/shopifyProducts.js";
import { slugify } from "./utilities.js";

// SKU suffix and price per variant. The base SKU (11×14" Matted) is how existing
// products are found, so it must not change.
const VARIANTS = [
	{ finish: "Print only", dimensions: [8.5, 11], suffix: "-S_U", price: "52.00" },
	{ finish: "Print only", dimensions: [13, 17], suffix: "-L_U", price: "152.00" },
	{ finish: "Print only", dimensions: [17, 22], suffix: "-XL_U", price: "192.00" },

	{ finish: "Matted", dimensions: [11, 14], suffix: "", price: "72.00" },
	{ finish: "Matted", dimensions: [18, 24], suffix: "-L_M", price: "172.00" },
] as const;

const CATEGORY_NAME = "Home & Garden > Decor > Artwork > Posters, Prints, & Visual Artwork > Prints";

const taxonomySearchQuery = `
query taxonomySearch($search: String!) {
	taxonomy {
		categories(first: 50, search: $search) {
			nodes { id fullName }
		}
	}
}`;

// 10 variants is more than we sell, so leftover ones show up too
const currentProductsQuery = `
query currentProducts($ids: [ID!]!) {
	nodes(ids: $ids) {
		... on Product {
			id
			title
			tags
			category { id fullName }
			options { name optionValues { name } }
			variants(first: 10) { nodes { sku price selectedOptions { name value } inventoryItem { tracked } } }
			omitFromFeatured: metafield(namespace: "custom", key: "omit_from_featured") { value }
		}
	}
}`;

// adds to the product's tags; setting `tags` in productSet would replace them all
const tagsAddMutation = `
mutation addTags($id: ID!, $tags: [String!]!) {
	tagsAdd(id: $id, tags: $tags) {
		userErrors { field message }
	}
}`;

const productSetMutation = `
mutation upsertProduct($identifier: ProductSetIdentifiers, $input: ProductSetInput!) {
	productSet(synchronous: true, identifier: $identifier, input: $input) {
		product { id handle }
		userErrors { field message code }
	}
}`;

function dimensionsToString(dimensions: readonly [number, number]): string {
	return dimensions[0] + "×" + dimensions[1] + "\"";
}

type Variant = (typeof VARIANTS)[number];

function variantOptions(variant: Variant) {
	return [
		{ optionName: "Finish", name: variant.finish },
		{ optionName: "Dimensions", name: dimensionsToString(variant.dimensions) },
	];
}

// collects each option's distinct values, in the order the variants list them
function buildProductOptions(variants: readonly Variant[]) {
	const options = new Map<string, Set<string>>();
	for (const { optionName, name } of variants.flatMap(variantOptions)) {
		if (!options.has(optionName)) options.set(optionName, new Set());
		options.get(optionName)!.add(name);
	}
	return [...options].map(([name, values]) => ({ name, values: [...values].map((value) => ({ name: value })) }));
}

// get Shopify's id for the taxonomy category
async function findCategoryId(fullName: string): Promise<string> {
	const leaf = fullName.split(" > ").at(-1)!;
	const res = await runQuery(taxonomySearchQuery, { search: leaf });
	const match = res.data.taxonomy.categories.nodes.find((c: { fullName: string }) => c.fullName === fullName);
	if (!match) throw new Error(`Shopify taxonomy category not found: ${fullName}`);
	return match.id;
}

type CurrentProduct = {
	id: string;
	title: string;
	tags: string[];
	category: { id: string; fullName: string } | null;
	options: { name: string; optionValues: { name: string }[] }[];
	variants: {
		nodes: {
			sku: string | null;
			price: string;
			selectedOptions: { name: string; value: string }[];
			inventoryItem: { tracked: boolean };
		}[];
	};
	omitFromFeatured: { value: string } | null;
};

// product id -> the values in Shopify now
async function currentProductsById(ids: string[]): Promise<Map<string, CurrentProduct>> {
	const map = new Map<string, CurrentProduct>();
	for (let i = 0; i < ids.length; i += 25) {
		const res = await runQuery(currentProductsQuery, { ids: ids.slice(i, i + 25) });
		for (const p of res.data.nodes) if (p) map.set(p.id, p);
	}
	return map;
}

function productInput(sketch: ParsedSketch, categoryId: string, assets?: ProductAssets) {
	return {
		// without assets, omit both fields so existing media and thumbnail are left as they are.
		// with assets, `files` replaces the product's whole media list.
		...(assets && {
			files: [{ id: assets.image, alt: sketch.Subject }],
			metafields: [
				{ namespace: "custom", key: "thumbnail", type: "file_reference", value: assets.thumbnail },
			],
		}),
		title: sketch.Subject,
		category: categoryId,
		productOptions: buildProductOptions(VARIANTS),
		variants: VARIANTS.map((v) => ({
			optionValues: variantOptions(v),
			sku: `${sketch.SKU}${v.suffix}`,
			price: v.price,
			inventoryItem: { tracked: false }, // prints never sell out
		})),
	};
}

type ProductInput = ReturnType<typeof productInput>;

const formatOptions = (options: { name: string; values: { name: string }[] }[]) =>
	options.map((o) => `${o.name} (${o.values.map((v) => v.name).join(", ")})`).join(", ");

// Describes metafield changes in products
function describeChanges(
	current: CurrentProduct,
	sketch: ParsedSketch,
	input: ProductInput,
): string[] {
	const changes: string[] = [];
	const compare = (label: string, from: string, to: string) => {
		if (from !== to) changes.push(`${label}: ${from} → ${to}`);
	};

	// Compare the product's own fields
	compare("title", current.title, input.title.trim());
	if (current.category?.id !== input.category) {
		changes.push(`category: ${current.category?.fullName ?? "none"} → ${CATEGORY_NAME}`);
	}
	compare(
		"options",
		formatOptions(current.options.map((o) => ({ name: o.name, values: o.optionValues }))),
		formatOptions(input.productOptions),
	);

	// Compare each variant, matched by SKU
	const currentVariants = new Map(current.variants.nodes.map((v) => [v.sku, v]));
	for (const variant of input.variants) {
		const existing = currentVariants.get(variant.sku);
		if (!existing) {
			changes.push(`add variant: ${variant.sku}`);
			continue;
		}
		if (Number(existing.price) !== Number(variant.price)) {
			changes.push(`price (${variant.sku}): ${existing.price} → ${variant.price}`);
		}
		compare(
			`track inventory (${variant.sku})`,
			String(existing.inventoryItem.tracked),
			String(variant.inventoryItem.tracked),
		);
		compare(
			`variant (${variant.sku})`,
			existing.selectedOptions.map((o) => `${o.name} ${o.value}`).join(", "),
			variant.optionValues.map((o) => `${o.optionName} ${o.name}`).join(", "),
		);
	}
	// Find variants the export would remove
	const wantedSkus = new Set<string | null>(input.variants.map((v) => v.sku));
	for (const v of current.variants.nodes) {
		if (!wantedSkus.has(v.sku)) changes.push(`remove variant: ${v.sku || "(no SKU)"}`);
	}

	// Shopify tags ignore case
	if (!current.tags.some((t) => t.toLowerCase() === sketch.City.trim().toLowerCase())) {
		changes.push(`add tag: ${sketch.City}`);
	}

	// Sheets without an Out column leave the metafield alone
	if (sketch.Out !== undefined) {
		compare("omit_from_featured", current.omitFromFeatured?.value ?? "none", String(sketch.Out));
	}
	return changes;
}

// writes one product to Shopify and tags it with its city. Creates it when there's no `existingId`.
async function upsertProduct(
	sketch: ParsedSketch,
	input: ProductInput,
	existingId: string | undefined,
) {
	// Create or update the product
	const res = await runQuery(productSetMutation, {
		identifier: existingId
			? { id: existingId }
			: undefined,
		input: existingId
			? input
			: { ...input, handle: `${slugify(sketch.Subject)}` },
	});
	const { userErrors, product } = res.data.productSet;
	if (userErrors.length) throw new Error(JSON.stringify(userErrors));

	// Add the city tag, keeping any existing tags
	const tagged = await runQuery(tagsAddMutation, { id: product.id, tags: [sketch.City] });
	const tagErrors = tagged.data.tagsAdd.userErrors;
	if (tagErrors.length) throw new Error(`tagsAdd "${sketch.City}": ${JSON.stringify(tagErrors)}`);

	// Set omit_from_featured on its own, since productSet could drop metafields left out of its list
	if (sketch.Out !== undefined) {
		const set = await runQuery(metafieldsSetMutation, {
			metafields: [{
				ownerId: product.id,
				namespace: "custom",
				key: "omit_from_featured",
				type: "boolean",
				value: String(sketch.Out),
			}],
		});
		const metafieldErrors = set.data.metafieldsSet.userErrors;
		if (metafieldErrors.length) throw new Error(`omit_from_featured: ${JSON.stringify(metafieldErrors)}`);
	}
}

type UpdateProductsOptions = {
	/** SKU -> uploaded images; sketches without an entry keep their current media */
	assets?: Map<string, ProductAssets> | undefined;
	/** log what would change without writing to Shopify */
	dryRun?: boolean | undefined;
};

export async function updateProducts(
	sketches: ParsedSketch[],
	{ assets = new Map(), dryRun = false }: UpdateProductsOptions = {},
) {
	// Verify the ID for Shopify's product type taxonomy
	const categoryId = await findCategoryId(CATEGORY_NAME);

	// Poll Shopify's API to check which products are already in its system.
	const existing = await productIdsBySku(sketches.map((s) => s.SKU));

	// Get the current values of those products to compare against.
	const currentProducts = await currentProductsById([...new Set(existing.values())]);

	let created = 0, updated = 0, unchanged = 0;
	const failed: { sku: string; error: string }[] = [];

	console.log("");

	for (const [i, sketch] of sketches.entries()) {
		// Log current item w. position
		const progress = styleText("dim", `[${i + 1}/${sketches.length}]`);
		const currSketch = `${styleText("cyan", sketch.SKU)} ${styleText("bold", sketch.Subject)}`;

		try {
			const existingId: string | undefined = existing.get(sketch.SKU); // Is this already in Shopify?
			const current = existingId ? currentProducts.get(existingId) : undefined;
			// Build the product as it should look in Shopify
			const productAssets = assets.get(sketch.SKU);
			const input = productInput(sketch, categoryId, productAssets);

			// Compare it with the current product, and skip it if nothing would change
			const changes = current ? describeChanges(current, sketch, input) : [];
			if (current && changes.length === 0 && !productAssets) {
				unchanged++;
				continue;
			}

			// If there are changes, log them.
			console.log(`${progress} ${currSketch}${existingId ? "" : styleText("green", " (new)")}`);
			for (const change of changes) console.log(`  ${change}`);

			if (!dryRun) await upsertProduct(sketch, input, existingId);
			existingId ? updated++ : created++;
		} catch (error) {
			failed.push({ sku: sketch.SKU, error: (error as Error).message });
		}

		console.log("");
	}

	// Print the results
	if (dryRun) {
		console.log(`dry run: ${created} created, ${updated} updated, ${unchanged} unchanged`);
		if (failed.length) console.error(failed.map((f) => `  ${f.sku}: ${f.error}`).join("\n"));
		return;
	}

	const withoutImages = sketches.filter((s) => !assets.has(s.SKU)).length;
	console.log(`\n${created} created, ${updated} updated, ${unchanged} unchanged, ${failed.length} failed, ${withoutImages} without images`);
	if (failed.length) console.error(failed.map((f) => `  ${f.sku}: ${f.error}`).join("\n"));
}
