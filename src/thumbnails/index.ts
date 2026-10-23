import type { Dirent } from "node:fs";
import { glob, mkdir } from "node:fs/promises";
import { in_dir, thumbnails_dir } from "../config.js";
import { buildThumbnails, type Thumbnail } from "./build.js";

export async function syncThumbnails() {
	const images: Dirent[] = await Array.fromAsync(glob(`${in_dir}/**/*.{jpg,jpeg}`, { withFileTypes: true }));
	if (images.length === 0) throw console.error("Could not find any (jpg, jpeg) files in " + in_dir);

	await mkdir(thumbnails_dir, { recursive: true });
	const thumbnails: Thumbnail[] = await buildThumbnails(images, thumbnails_dir);

	return thumbnails;
}
