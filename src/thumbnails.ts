import { mkdir, readdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { in_dir, out_dir } from "./config.js";

export type Thumbnail = {
	sku: string;
	url: string;
	fileName: string;
	alt: string;
};

const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp", ".tif", ".tiff"]);

const remoteUrl = "https://kikidotdirectory.github.io/lca_assets/";

export async function makeAllThumbnails(): Promise<Thumbnail[]> {
	const folders = (await readdir(in_dir, { withFileTypes: true }))
		.filter((entry) => entry.isDirectory())
		.map((entry) => entry.name)
		.sort();

	// keyed by sku so a sku in multiple folders keeps only the last one
	const thumbnails = new Map<string, Thumbnail>();

	for (const folder of folders) {
		for (const thumbnail of await makeThumbnails(path.join(in_dir, folder), "thumbnails")) {
			thumbnails.set(thumbnail.sku, thumbnail);
		}
	}

	return [...thumbnails.values()];
}

async function makeThumbnails(input_folder: string, thumbnailsFolderName: string): Promise<Thumbnail[]> {
	const thumbnailsDir = path.join(out_dir, thumbnailsFolderName);
	await mkdir(thumbnailsDir, { recursive: true });

	const files = (await readdir(input_folder))
		.filter((name) => IMAGE_EXTENSIONS.has(path.extname(name).toLowerCase())) // skips .DS_Store etc.
		.sort();

	const thumbnails: Thumbnail[] = [];

	for (const name of files) {
		const sku = name.split(" ")[0];
		if (!sku) {
			console.log(`could not parse ${name}`);
			continue;
		}

		const img = sharp(path.join(input_folder, name)).resize(340, 340, { fit: "inside", withoutEnlargement: true });
		const thumbnailName = sku + "_thumbnail.jpeg";
		const thumbnailPath = path.join(thumbnailsDir, thumbnailName);

		await img.flatten({ background: "#fff" }).jpeg({ quality: 75 }).toFile(thumbnailPath);
		thumbnails.push({
			sku,
			fileName: thumbnailName,
			url: `${remoteUrl}${thumbnailsFolderName}/${thumbnailName}`,
			alt: `${sku} thumbnail`,
		});
	}

	console.log(`built ${thumbnails.length} thumbnails`);
	return thumbnails;
}
