import { dropbox_psd_folder, thumbnails_dir } from "../config.js";
import { buildThumbnails } from "./build.js";
import { pushAssets, waitForPagesBuild } from "./githubPages.js";
import { createShopifyFiles } from "./shopifyFiles.js";
import { attachThumbnailsToProducts } from "./shopifyProducts.js";
import { type Thumbnail } from "./Thumbnail.js";

export async function syncThumbnails() {
	if (!dropbox_psd_folder) throw new Error("Set DROPBOX_PSD_FOLDER in .env to the Dropbox folder with the PSDs");

	console.log(`[1/4] building thumbnails from Dropbox ${dropbox_psd_folder}`);
	const thumbnails: Thumbnail[] = await buildThumbnails(dropbox_psd_folder, thumbnails_dir);
	if (thumbnails.length === 0) throw new Error("No thumbnails were built");

	console.log("[2/4] pushing assets & waiting for github pages");
	await waitForPagesBuild(await pushAssets());

	console.log("[3/4] creating shopify files");
	const uploaded = await createShopifyFiles(thumbnails);

	console.log("[4/4] attaching thumbnails to products");
	await attachThumbnailsToProducts(uploaded);

	console.log("finished uploading thumbnails");
}
