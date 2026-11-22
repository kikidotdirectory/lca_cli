import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const cache_dir = path.join(process.cwd(), "cache");
await fs.promises.mkdir(cache_dir, { recursive: true });

export const out_dir = path.join(process.cwd(), "_out");
await fs.promises.mkdir(out_dir, { recursive: true });
export const in_dir = path.join(process.cwd(), "_in");

export const assets_dir = path.join(process.cwd(), process.env.ASSETS_REPO_DIR ?? "../lca_assets");
export const thumbnails_dir = path.join(assets_dir, "thumbnails");
// resolves to src/image_processing from both src/config.ts and bin/config.js
export const image_processing_dir = fileURLToPath(new URL("../src/image_processing/", import.meta.url));
export const dropbox_psd_folder = process.env.DROPBOX_PSD_FOLDER;
export const dropboxStatePath = path.join(cache_dir, "dropbox-state.json");

export const spreadsheetId = process.env.SPREADSHEET_ID;
export const selectedSheetsPath = path.join(cache_dir, "selected-sheets.json");
export const completedSketchesPath = path.join(cache_dir, "completed-sketches.json");
