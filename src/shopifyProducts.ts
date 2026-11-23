import type { ParsedSketch } from "./sheets.js";
import { runQuery } from "./shopify.js";
import type { ProductAssets } from "./thumbnails/index.js";
import { productIdsBySku } from "./thumbnails/shopifyProducts.js";
import { slugify } from "./utilities.js";

// SKU suffix and price per variant. The base SKU (Small, Matted) is how existing
// products are found, so it must not change.
const VARIANTS = [
	{ size: "Small", mat: "Matted", suffix: "", price: "72.00" },
	{ size: "Small", mat: "Unmatted", suffix: "-U", price: "52.00" },
	{ size: "Large", mat: "Matted", suffix: "-L", price: "172.00" },
	{ size: "Large", mat: "Unmatted", suffix: "-L-U", price: "152.00" },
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

const collectionsByTitleQuery = `
query collectionsByTitle($query: String!) {
	collections(first: 50, query: $query) {
		nodes { id title }
	}
}`;

const collectionCreateMutation = `
mutation createCollection($collection: CollectionCreateInput!) {
	collectionCreate(collection: $collection) {
		collection { id }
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

async function findCategoryId(fullName: string): Promise<string> {
	const leaf = fullName.split(" > ").at(-1)!;
	const res = await runQuery(taxonomySearchQuery, { search: leaf });
	const match = res.data.taxonomy.categories.nodes.find((c: { fullName: string }) => c.fullName === fullName);
	if (!match) throw new Error(`Shopify taxonomy category not found: ${fullName}`);
	return match.id;
}

// find a collection by exact title, creating it if missing
async function findOrCreateCollection(title: string): Promise<string> {
	const res = await runQuery(collectionsByTitleQuery, { query: `title:"${title.replace(/"/g, "\\\"")}"` });
	const match = (res.data.collections.nodes as { id: string; title: string }[]).find((c) => c.title === title);
	if (match) return match.id;

	const created = await runQuery(collectionCreateMutation, { collection: { title } });
	const { userErrors, collection } = created.data.collectionCreate;
	if (userErrors.length) throw new Error(`collectionCreate "${title}": ${JSON.stringify(userErrors)}`);
	console.log(`  created collection "${title}"`);
	return collection.id;
}

function productInput(sketch: ParsedSketch, categoryId: string, collectionId: string, assets?: ProductAssets) {
	return {
		// without assets, omit both fields so existing media and thumbnail are left as they are.
		// with assets, `files` replaces the product's whole media list.
		...(assets && {
			files: [{ id: assets.image, alt: sketch.Subject }],
			metafields: [{ namespace: "custom", key: "thumbnail", type: "file_reference", value: assets.thumbnail }],
		}),
		title: sketch.Subject,
		category: categoryId,
		collections: [collectionId],
		productOptions: [
			{ name: "Size", values: [{ name: "Small" }, { name: "Large" }] },
			{ name: "Finish", values: [{ name: "Matted" }, { name: "Unmatted" }] },
		],
		variants: VARIANTS.map((v) => ({
			optionValues: [{ optionName: "Size", name: v.size }, { optionName: "Finish", name: v.mat }],
			sku: `${sketch.SKU}${v.suffix}`,
			price: v.price,
		})),
	};
}

// creates or updates one product per sketch. Existing products are matched by the
// small variant's SKU, so products from earlier CSV imports are updated in place.
// `assets` maps SKU -> uploaded images; sketches without an entry keep their current media.
export async function syncProducts(sketches: ParsedSketch[], assets = new Map<string, ProductAssets>()) {
	const categoryId = await findCategoryId(CATEGORY_NAME);
	const existing = await productIdsBySku(sketches.map((s) => s.SKU));
	const collections = new Map<string, string>();

	let created = 0, updated = 0;
	const failed: { sku: string; error: string }[] = [];

	for (const [i, sketch] of sketches.entries()) {
		process.stdout.write(`\r  shopify: ${i + 1}/${sketches.length}`);
		try {
			if (!collections.has(sketch.City)) collections.set(sketch.City, await findOrCreateCollection(sketch.City));

			const existingId = existing.get(sketch.SKU);
			const input = productInput(sketch, categoryId, collections.get(sketch.City)!, assets.get(sketch.SKU));
			const res = await runQuery(productSetMutation, {
				identifier: existingId ? { id: existingId } : undefined,
				input: existingId ? input : { ...input, handle: `${slugify(sketch.City)}-${slugify(sketch.Subject)}` },
			});

			const { userErrors } = res.data.productSet;
			if (userErrors.length) throw new Error(JSON.stringify(userErrors));
			existingId ? updated++ : created++;
		} catch (error) {
			failed.push({ sku: sketch.SKU, error: (error as Error).message });
		}
	}

	const withoutImages = sketches.filter((s) => !assets.has(s.SKU)).length;
	console.log(`\n${created} created, ${updated} updated, ${failed.length} failed, ${withoutImages} without images`);
	if (failed.length) console.error(failed.map((f) => `  ${f.sku}: ${f.error}`).join("\n"));
}
