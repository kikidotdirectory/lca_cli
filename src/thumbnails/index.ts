import { dropbox_psd_folder, thumbnails_dir } from "../config.js";
import { buildThumbnails, productImageFor } from "./build.js";
import { pushAssets, waitForPagesBuild } from "./githubPages.js";
import { createShopifyFiles } from "./shopifyFiles.js";
import { attachThumbnailsToProducts, previewThumbnailAttachments, productIdsBySku } from "./shopifyProducts.js";
import type { Thumbnail, UploadedThumbnail } from "./Thumbnail.js";

// Shopify file ids for one sketch's images
export type ProductAssets = { thumbnail: string; image: string };

// builds the images into the local assets folder
async function build(): Promise<Thumbnail[]> {
	if (!dropbox_psd_folder) throw new Error("Set DROPBOX_PSD_FOLDER in .env to the Dropbox folder with the PSDs");

	console.log(`building thumbnails from Dropbox ${dropbox_psd_folder}`);
	const thumbnails = await buildThumbnails(dropbox_psd_folder, thumbnails_dir);
	if (thumbnails.length === 0) throw new Error("No thumbnails were built");
	return thumbnails;
}

async function buildAndPublish(): Promise<Thumbnail[]> {
	const thumbnails = await build();

	console.log("pushing assets & waiting for github pages");
	await waitForPagesBuild(await pushAssets());
	return thumbnails;
}

// only thumbnails whose SKU is in `skus`, so files without a product aren't uploaded
function withProducts(thumbnails: Thumbnail[], skus: Set<string>): Thumbnail[] {
	const matched = thumbnails.filter((t) => skus.has(t.sku));
	const skipped = thumbnails.length - matched.length;
	if (skipped) console.log(`skipping ${skipped} image(s) with no matching product`);
	return matched;
}

// a dry run still builds the images locally, but doesn't push to GitHub or write to Shopify
export async function syncThumbnails({ dryRun = false }: { dryRun?: boolean } = {}) {
	if (dryRun) return previewThumbnailAttachments(await build());

	const built = await buildAndPublish();
	const products = await productIdsBySku(built.map((t) => t.sku));
	const thumbnails = withProducts(built, new Set(products.keys()));

	console.log("creating shopify files");
	const uploaded = await createShopifyFiles(thumbnails);

	console.log("attaching thumbnails to products");
	await attachThumbnailsToProducts(uploaded);

	console.log("finished uploading thumbnails");
}

// builds and publishes every image, then uploads the thumbnail and watermarked image
// to Shopify files for each SKU in `skus` (the products being exported)
export async function uploadProductAssets(skus: Iterable<string>): Promise<Map<string, ProductAssets>> {
	const thumbnails = withProducts(await buildAndPublish(), new Set(skus));

	console.log("creating shopify files");
	const uploaded = await createShopifyFiles([...thumbnails, ...thumbnails.map(productImageFor)]);

	const byFileName = new Map<string, UploadedThumbnail>(uploaded.map((u) => [u.fileName, u]));
	const assets = new Map<string, ProductAssets>();
	for (const t of thumbnails) {
		const image = byFileName.get(productImageFor(t).fileName);
		const thumbnail = byFileName.get(t.fileName);
		if (image && thumbnail) assets.set(t.sku, { thumbnail: thumbnail.gid, image: image.gid });
	}
	return assets;
}
