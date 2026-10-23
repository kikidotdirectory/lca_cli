import type { Dirent } from "node:fs";
import { glob, mkdir } from "node:fs/promises";
import { in_dir, out_dir } from "../config.js";

async function buildThumbnails() {
	const images: Dirent[] = await Array.fromAsync(glob(`${in_dir}/**/*.{jpg,jpeg}`, { withFileTypes: true }));
	if (images.length === 0) throw console.error("Could not find any (jpg, jpeg) files in " + in_dir);

	const thumbnailsDir = `${out_dir}/thumbnails`;
	await mkdir(thumbnailsDir, { recursive: true });

	console.log(images);
}

await buildThumbnails();
