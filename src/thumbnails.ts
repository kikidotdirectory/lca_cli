import { mkdir, readdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

export type Thumbnails = Record<string, string>;

const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp", ".tif", ".tiff"]);

export async function makeAllThumbnails(inDir: string, outDir: string): Promise<Thumbnails> {
	const folders = (await readdir(inDir, { withFileTypes: true }))
		.filter((entry) => entry.isDirectory())
		.map((entry) => entry.name)
		.sort();

	const thumbnails: Thumbnails = {};

	for (const folder of folders) {
		Object.assign(thumbnails, await makeThumbnails(path.join(inDir, folder), path.join(outDir, "thumbnails")));
	}

	return thumbnails;
}

async function makeThumbnails(folder: string, thumbnailsDir: string): Promise<Thumbnails> {
	await mkdir(thumbnailsDir, { recursive: true });

	const files = (await readdir(folder))
		.filter((name) => IMAGE_EXTENSIONS.has(path.extname(name).toLowerCase())) // skips .DS_Store etc.
		.sort();

	const thumbnails: Thumbnails = {};

	for (const name of files) {
		const sku = name.split(" ")[0];
		if (!sku) {
			console.log(`could not parse ${name}`);
			continue;
		}

		const img = sharp(path.join(folder, name)).resize(340, 340, { fit: "inside", withoutEnlargement: true });
		const thumbnailPath = path.join(thumbnailsDir, `${sku}_thumbnail.jpg`);

		await img.flatten({ background: "#fff" }).jpeg({ quality: 75 }).toFile(thumbnailPath);
		thumbnails[sku] = thumbnailPath;
	}

	console.log(`built ${Object.keys(thumbnails).length} thumbnails`);
	return thumbnails;
}
