import { styleText } from "node:util";
import type { ParsedSketch } from "./sheets.js";
import { runQuery } from "./shopify.js";
import type { ProductAssets } from "./thumbnails/index.js";
import { productIdsBySku } from "./thumbnails/shopifyProducts.js";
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

function productInput(sketch: ParsedSketch, categoryId: string, assets?: ProductAssets) {
	return {
		// without assets, omit both fields so existing media and thumbnail are left as they are.
		// with assets, `files` replaces the product's whole media list.
		...(assets && {
			files: [{ id: assets.image, alt: sketch.Subject }],
			metafields: [
				{ namespace: "custom", key: "thumbnail", type: "file_reference", value: assets.thumbnail },
				...(sketch.Out === undefined
					? []
					: [{ namespace: "custom", key: "omit_from_featured", type: "boolean", value: String(sketch.Out) }]),
			],
		}),
		title: sketch.Subject,
		category: categoryId,
		productOptions: buildProductOptions(VARIANTS),
		variants: VARIANTS.map((v) => ({
			optionValues: variantOptions(v),
			sku: `${sketch.SKU}${v.suffix}`,
			price: v.price,
		})),
	};
}

type UpdateProductsOptions = {
	/** SKU -> uploaded images; sketches without an entry keep their current media */
	assets?: Map<string, ProductAssets> | undefined;
	/** log what would change without writing to Shopify */
	dryRun?: boolean | undefined;
};

// creates or updates one product per sketch. Existing products are matched by the
// base SKU (11×14" Matted), so products from earlier CSV imports are updated in place.
export async function updateProducts(
	sketches: ParsedSketch[],
	{ assets = new Map(), dryRun = false }: UpdateProductsOptions = {},
) {
	// Verify the ID for Shopify's product type taxonomy
	const categoryId = await findCategoryId(CATEGORY_NAME);

	// Poll Shopify's API to check which products are already in its system.
	const existing = await productIdsBySku(sketches.map((s) => s.SKU));

	let created = 0, updated = 0;
	const failed: { sku: string; error: string }[] = [];

	console.log("");

	for (const [i, sketch] of sketches.entries()) {
		// Log the current item
		const progress = styleText("dim", `[${i + 1}/${sketches.length}]`);
		const currSketch = `${styleText("cyan", sketch.SKU)} ${styleText("bold", sketch.Subject)}`;
		console.log(`${progress} ${currSketch}`);

		try {
			const existingId: string | undefined = existing.get(sketch.SKU); // Is this already in Shopify?
			const input = productInput(sketch, categoryId, assets.get(sketch.SKU));

			if (dryRun) {
				console.log(`  would ${existingId ? `update ${existingId}` : "create"}: ${sketch.SKU} ${sketch.Subject}`);
			} else {
				const res = await runQuery(productSetMutation, {
					identifier: existingId
						? { id: existingId }
						: undefined,
					input: existingId
						? input
						: { ...input, handle: `${slugify(sketch.City)}-${slugify(sketch.Subject)}` },
				});
				const { userErrors, product } = res.data.productSet;
				if (userErrors.length) throw new Error(JSON.stringify(userErrors));

				const tagged = await runQuery(tagsAddMutation, { id: product.id, tags: [sketch.City] });
				const tagErrors = tagged.data.tagsAdd.userErrors;
				if (tagErrors.length) throw new Error(`tagsAdd "${sketch.City}": ${JSON.stringify(tagErrors)}`);
			}
			existingId ? updated++ : created++;
		} catch (error) {
			failed.push({ sku: sketch.SKU, error: (error as Error).message });
		}

		console.log("");
	}

	if (dryRun) {
		console.log(`dry run: ${created} would be created, ${updated} would be updated, nothing was written`);
		if (failed.length) console.error(failed.map((f) => `  ${f.sku}: ${f.error}`).join("\n"));
		return;
	}

	const withoutImages = sketches.filter((s) => !assets.has(s.SKU)).length;
	console.log(`\n${created} created, ${updated} updated, ${failed.length} failed, ${withoutImages} without images`);
	if (failed.length) console.error(failed.map((f) => `  ${f.sku}: ${f.error}`).join("\n"));
}
