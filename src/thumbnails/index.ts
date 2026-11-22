import { dropbox_psd_folder, thumbnails_dir } from "../config.js";
import { buildThumbnails, productImageFor } from "./build.js";
import { pushAssets, waitForPagesBuild } from "./githubPages.js";
import { createShopifyFiles } from "./shopifyFiles.js";
import { attachThumbnailsToProducts } from "./shopifyProducts.js";
import type { Thumbnail, UploadedThumbnail } from "./Thumbnail.js";

// Shopify file ids for one sketch's images
export type ProductAssets = { thumbnail: string; image: string };

async function buildAndPublish(): Promise<Thumbnail[]> {
	if (!dropbox_psd_folder) throw new Error("Set DROPBOX_PSD_FOLDER in .env to the Dropbox folder with the PSDs");

	console.log(`building thumbnails from Dropbox ${dropbox_psd_folder}`);
	const thumbnails = await buildThumbnails(dropbox_psd_folder, thumbnails_dir);
	if (thumbnails.length === 0) throw new Error("No thumbnails were built");

	console.log("pushing assets & waiting for github pages");
	await waitForPagesBuild(await pushAssets());
	return thumbnails;
}

export async function syncThumbnails() {
	const thumbnails = await buildAndPublish();

	console.log("creating shopify files");
	const uploaded = await createShopifyFiles(thumbnails);

	console.log("attaching thumbnails to products");
	await attachThumbnailsToProducts(uploaded);

	console.log("finished uploading thumbnails");
}

// builds, publishes and uploads each sketch's thumbnail and watermarked image to Shopify files
export async function uploadProductAssets(): Promise<Map<string, ProductAssets>> {
	const thumbnails = await buildAndPublish();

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
