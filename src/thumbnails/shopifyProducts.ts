import { runQuery } from "../shopify.js";
import type { Thumbnail, UploadedThumbnail } from "./Thumbnail.js";

const variantsBySkuQuery = `
query variantsBySku($query: String!) {
        productVariants(first: 250, query: $query) {
                nodes { id sku product { id } }
        }
}`;

// sets only the metafields passed in; a product's other metafields are left as they are
export const metafieldsSetMutation = `
mutation setMetafields($metafields: [MetafieldsSetInput!]!) {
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

// logs what attachThumbnailsToProducts would change, without writing. Takes thumbnails that
// haven't been uploaded, since a dry run has no Shopify file ids.
export async function previewThumbnailAttachments(thumbnails: Thumbnail[]) {
	const products = await productIdsBySku(thumbnails.map((t) => t.sku));
	const matched = thumbnails.filter((t) => products.has(t.sku));
	const missing = thumbnails.filter((t) => !products.has(t.sku));

	for (const t of matched) console.log(`  would attach ${t.fileName} to ${products.get(t.sku)}`);
	if (missing.length) console.warn(`no product found for: ${missing.map((t) => t.sku).join(", ")}`);
	console.log(`dry run: ${matched.length} thumbnail(s) would be attached, nothing was uploaded`);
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
