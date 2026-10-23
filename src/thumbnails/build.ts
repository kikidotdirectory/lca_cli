import type { Dirent } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

export type Thumbnail = {
	sku: string;
	url: string;
	fileName: string;
	alt: string;
};

const remoteUrl = "https://kikidotdirectory.github.io/lca_assets/";

export async function buildThumbnails(files: Dirent[], thumbnailsDir: string): Promise<Thumbnail[]> {
	await rm(thumbnailsDir, { recursive: true, force: true });
	await mkdir(thumbnailsDir, { recursive: true });

	// keyed by sku so a sku in multiple folders keeps only the last one
	const thumbnails = new Map<string, Thumbnail>();

	for (const file of files) {
		const thumbnail = await buildThumbnail(file, thumbnailsDir);
		if (thumbnail) thumbnails.set(thumbnail.sku, thumbnail);
	}

	const thumbnailsArray = [...thumbnails.values()];
	console.log(`built ${thumbnailsArray.length} thumbnails`);
	return thumbnailsArray;
}

async function buildThumbnail(
	filePath: Dirent,
	thumbnailsDir: string,
): Promise<Thumbnail | void> {
	const name = filePath.name;
	const sku = name.split(" ")[0];
	if (!sku) {
		console.log(`could not parse ${name}`);
		return;
	}

	const img = sharp(path.join(filePath.parentPath, filePath.name)).resize(340, 340, {
		fit: "inside",
		withoutEnlargement: true,
	});
	const thumbnailName = sku + "_thumbnail.jpeg";
	const thumbnailPath = path.join(thumbnailsDir, thumbnailName);

	await img.flatten({ background: "#fff" }).jpeg({ quality: 75 }).toFile(thumbnailPath);
	return ({
		sku,
		fileName: thumbnailName,
		url: `${remoteUrl}thumbnails/${thumbnailName}`,
		alt: `${sku} thumbnail`,
	});
}
