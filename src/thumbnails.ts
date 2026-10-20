import { mkdir, readdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { in_dir, out_dir } from "./config.js";

export type Thumbnails = Record<string, string>;

const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp", ".tif", ".tiff"]);

const remoteUrl = "https://kikidotdirectory.github.io/lca_assets/";

export async function makeAllThumbnails(): Promise<Thumbnails> {
	const folders = (await readdir(in_dir, { withFileTypes: true }))
		.filter((entry) => entry.isDirectory())
		.map((entry) => entry.name)
		.sort();

	const thumbnails: Thumbnails = {};

	for (const folder of folders) {
		Object.assign(thumbnails, await makeThumbnails(path.join(in_dir, folder), "thumbnails"));
	}

	return thumbnails;
}

async function makeThumbnails(input_folder: string, thumbnailsFolderName: string): Promise<Thumbnails> {
	const thumbnailsDir = path.join(out_dir, thumbnailsFolderName);
	await mkdir(thumbnailsDir, { recursive: true });

	const files = (await readdir(input_folder))
		.filter((name) => IMAGE_EXTENSIONS.has(path.extname(name).toLowerCase())) // skips .DS_Store etc.
		.sort();

	const thumbnails: Thumbnails = {};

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
		thumbnails[sku] = `${remoteUrl}${thumbnailsFolderName}/${thumbnailName}`;
	}

	console.log(`built ${Object.keys(thumbnails).length} thumbnails`);
	return thumbnails;
}
