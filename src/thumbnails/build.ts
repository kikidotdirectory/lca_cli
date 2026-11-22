// Runs src/image_processing/dropbox_build.py, which downloads the PSDs from Dropbox and
// writes <sku>.jpg (watermarked) and <sku>_thumb.jpg for each into thumbnailsDir.

import { spawn } from "node:child_process";
import { mkdir, readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { cache_dir, dropboxStatePath, image_processing_dir } from "../config.js";
import type { Thumbnail } from "./Thumbnail.js";

const remoteUrl = "https://kikidotdirectory.github.io/lca_assets/";

export async function buildThumbnails(dropboxFolder: string, thumbnailsDir: string): Promise<Thumbnail[]> {
	await mkdir(thumbnailsDir, { recursive: true });
	const manifestPath = path.join(cache_dir, "dropbox-manifest.json");

	await runPython("dropbox_build.py", [
		dropboxFolder,
		"-o",
		thumbnailsDir,
		"--state",
		dropboxStatePath,
		"--manifest",
		manifestPath,
	]);

	const skus: string[] = JSON.parse(await readFile(manifestPath, "utf8"));

	// drop JPGs left over from PSDs that are no longer in Dropbox
	const keep = new Set(skus.flatMap((sku) => [`${sku}.jpg`, `${sku}_thumb.jpg`]));
	for (const file of await readdir(thumbnailsDir)) {
		if (!keep.has(file)) await rm(path.join(thumbnailsDir, file), { recursive: true });
	}

	const thumbnails = skus.map((sku) => asset(sku, `${sku}_thumb.jpg`, `${sku} thumbnail`));
	console.log(`built ${thumbnails.length} thumbnails`);
	return thumbnails;
}

function asset(sku: string, fileName: string, alt: string): Thumbnail {
	return { sku, fileName, url: `${remoteUrl}thumbnails/${fileName}`, alt, gid: undefined };
}

// the watermarked full-size <sku>.jpg that dropbox_build.py writes next to each thumbnail
export function productImageFor(thumbnail: Thumbnail): Thumbnail {
	return asset(thumbnail.sku, `${thumbnail.sku}.jpg`, thumbnail.sku);
}

function runPython(script: string, args: string[]): Promise<void> {
	return new Promise((resolve, reject) => {
		const child = spawn(
			"uv",
			["run", "--project", image_processing_dir, path.join(image_processing_dir, script), ...args],
			{ stdio: "inherit" },
		);
		child.on("error", reject);
		child.on("exit", (code) => {
			if (code === 0) resolve();
			else reject(new Error(`${script} exited with code ${code}`));
		});
	});
}
