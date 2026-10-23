import { mkdir, readdir, rm } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

export type Thumbnail = {
	sku: string;
	url: string;
	fileName: string;
	alt: string;
};

const remoteUrl = "https://kikidotdirectory.github.io/lca_assets/";

export async function makeAllThumbnails(filePaths: string[], thumbnailsDir: string): Promise<Thumbnail[]> {
	await rm(thumbnailsDir, { recursive: true, force: true });
	await mkdir(thumbnailsDir, { recursive: true });

	// keyed by sku so a sku in multiple folders keeps only the last one
	const thumbnails = new Map<string, Thumbnail>();

	for (const path of filePaths) {
		for (const thumbnail of await makeThumbnails(path, thumbnailsDir, "thumbnails")) {
			thumbnails.set(thumbnail.sku, thumbnail);
		}
	}

	return [...thumbnails.values()];
}

async function makeThumbnails(
	input_folder: string,
	thumbnailsDir: string,
	thumbnailsFolderName: string,
): Promise<Thumbnail[]> {
	const files = await readdir(input_folder);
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
