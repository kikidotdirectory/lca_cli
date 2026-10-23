import type { Dirent } from "node:fs";
import { glob, mkdir } from "node:fs/promises";
import { in_dir, thumbnails_dir } from "../config.js";
import { buildThumbnails } from "./build.js";
import { pushAssets, waitForPagesBuild } from "./githubPages.js";
import { createShopifyFiles } from "./shopifyFiles.js";
import { type Thumbnail } from "./Thumbnail.js";

export async function syncThumbnails() {
	const images: Dirent[] = await Array.fromAsync(glob(`${in_dir}/**/*.{jpg,jpeg}`, { withFileTypes: true }));
	if (images.length === 0) throw console.error("Could not find any (jpg, jpeg) files in " + in_dir);
	console.log(`found ${images.length} images in ${in_dir}`);

	await mkdir(thumbnails_dir, { recursive: true });
	console.log("[1/3] building thumbnails");
	const thumbnails: Thumbnail[] = await buildThumbnails(images, thumbnails_dir);

	console.log("[2/3] pushing assets & waiting for github pages");
	await waitForPagesBuild(await pushAssets());

	console.log("[3/3] creating shopify files");
	await createShopifyFiles(thumbnails);

	console.log("finished uploading thumbnails");
	return thumbnails;
}
