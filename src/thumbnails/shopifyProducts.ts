import { runQuery } from "../shopify.js";
import type { UploadedThumbnail } from "./Thumbnail.js";

const variantsBySkuQuery = `
query variantsBySku($query: String!) {
        productVariants(first: 250, query: $query) {
                nodes { id sku product { id } }
        }
}`;

const metafieldsSetMutation = `
mutation setThumbnails($metafields: [MetafieldsSetInput!]!) {
	metafieldsSet(metafields: $metafields) {
		metafields { id }
		userErrors { field message code }
	}
}`;

export async function productIdsBySku(skus: string[]): Promise<Map<string, string>> {
	const map = new Map<string, string>();
	for (let i = 0; i < skus.length; i += 50) {
		const query = skus.slice(i, i + 50).map((s) => `sku:"${s}"`).join(" OR ");
		const res = await runQuery(variantsBySkuQuery, { query });
		for (const v of res.data.productVariants.nodes) map.set(v.sku, v.product.id);
	}
	return map;
}

export async function attachThumbnailsToProducts(thumbnails: UploadedThumbnail[]) {
	const products = await productIdsBySku(thumbnails.map((t) => t.sku));

	const missing = thumbnails.filter((t) => !products.has(t.sku));
	if (missing.length) console.warn(`no product found for: ${missing.map((t) => t.sku).join(", ")}`);

	const metafields = thumbnails
		.filter((t) => products.has(t.sku))
		.map((t) => ({
			ownerId: products.get(t.sku)!,
			namespace: "custom",
			key: "thumbnail",
			type: "file_reference",
			value: t.gid,
		}));

	// metafieldsSet accepts at most 25 metafields per call
	for (let i = 0; i < metafields.length; i += 25) {
		const res = await runQuery(metafieldsSetMutation, { metafields: metafields.slice(i, i + 25) });
		const { userErrors } = res.data.metafieldsSet;
		if (userErrors.length) throw new Error(JSON.stringify(userErrors));
	}
}
