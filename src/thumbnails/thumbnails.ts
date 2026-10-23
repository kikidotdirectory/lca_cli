import type { Dirent } from "node:fs";
import { glob, mkdir } from "node:fs/promises";
import { in_dir, thumbnails_dir } from "../config.js";
import { makeAllThumbnails } from "./buildThumbnails.js";

async function buildThumbnails() {
	const images: Dirent[] = await Array.fromAsync(glob(`${in_dir}/**/*.{jpg,jpeg}`, { withFileTypes: true }));
	if (images.length === 0) throw console.error("Could not find any (jpg, jpeg) files in " + in_dir);

	await mkdir(thumbnails_dir, { recursive: true });
	const thumbnails = await makeAllThumbnails(images, thumbnails_dir);
}
await buildThumbnails();
