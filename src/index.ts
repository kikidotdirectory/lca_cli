#!/usr/bin/env node

/* Simple hand-rolled script for setting up lingchen.art's Shopify backend
*/

import "dotenv/config";
import { Command } from "commander";
import { readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { createSheetsGateway, login } from "./auth.js";
import { buildShopifyImport } from "./build-exports.js";
import { cached } from "./cache.js";
import {
	HeaderNotFoundError,
	NoAccessError,
	NoSheetsSelectedError,
	NotLoggedInError,
	ParseError,
	SpreadsheetNotFoundError,
} from "./errors.js";
import { filterSheetsByLocation, filterSketchesByType, getCompletedSketches, getSelectedSheets } from "./sheets.js";
import { selectSheets } from "./sheets.js";
import { syncThumbnails } from "./thumbnails/index.js";
import type { UploadedThumbnail } from "./thumbnails/Thumbnail.js";
import { formatAge, splitList } from "./utilities.js";

const program: Command = new Command();

// resolves to package.json from both src/index.ts and bin/index.js
const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

program
	.name("lca")
	.description("lingchen-art CLI")
	.version(version)
	.addHelpText(
		"after",
		`
Workflow:
  1. lca login            sign in to Google
  2. lca sheets           choose which location sheets to use
  3. lca export [locs]    write the Shopify product CSV
  4. import the CSV in Shopify admin (Products → Import)
  5. lca thumbnails sync  build thumbnails and attach them to products`,
	);

function getSpreadsheetId(): string {
	const id = process.env.SPREADSHEET_ID;
	if (!id) program.error("Please set SPREADSHEET_ID in .env"); // exits
	return id;
}

program
	.command("login")
	.description("Sign in to Google and save the token.")
	.action(login);

program
	.command("sheets")
	.alias("sheetselect") // old name
	.description("Choose which sheets (locations) in the spreadsheet to use.")
	.action(async () => {
		const id = getSpreadsheetId();
		const gateway = await createSheetsGateway(id);
		await selectSheets(await gateway.sheetsList());
	});

// empty list = all, matching filterSheetsByLocation
program
	.command("export")
	.alias("build") // old name
	.description("Read completed sketches from the selected sheets and write the Shopify import CSV.")
	.argument("[locations...]", "Locations to import, e.g. `jc` or `nyc,hoboken` (default: all)")
	.option("-r, --refresh", "refresh cache data")
	.action(async (locationArgs: string[], opts) => {
		const locations = locationArgs.flatMap(splitList);
		const spreadsheetId = getSpreadsheetId();

		// Wait for the list of sheets from the Google Sheets API
		const gateway = await createSheetsGateway(spreadsheetId);
		const selectedSheets = filterSheetsByLocation(await getSelectedSheets(), locations);
		const sheetContents = await cached(
			["sheets", spreadsheetId, [...selectedSheets].sort()],
			10 * 60 * 1000, // 10 min
			() => gateway.getSheets(selectedSheets),
			{
				refresh: opts.refresh,
				onHit: (ageMs) =>
					console.log(
						`Using cached sheet data from ${formatAge(ageMs)} ago (pass --refresh to reload).`,
					),
			},
		);
		const sketches = filterSketchesByType(
			await getCompletedSketches(sheetContents, { write: false }),
		);

		const outPath = "dist/shopify-import.csv";
		await mkdir("dist", { recursive: true });
		await writeFile(outPath, buildShopifyImport(sketches), { flag: "w+" });
		console.log(`Wrote ${sketches.length} products to ${outPath}`);
	});

const thumbnails = program
	.command("thumbnails")
	.description("Manage product thumbnails.");

thumbnails
	.command("sync", { isDefault: true }) // bare `lca thumbnails` still runs sync
	.description("Build thumbnails from the Dropbox PSDs, publish them, and attach them to Shopify products.")
	.action(async () => await syncThumbnails());

try {
	await program.parseAsync();
} catch (error) {
	if (error instanceof NotLoggedInError) {
		program.error(`${error.message} Run \`lca login\`.`);
	}
	if (error instanceof NoAccessError || error instanceof SpreadsheetNotFoundError) {
		program.error(`${error.message} Check SPREADSHEET_ID in .env.`);
	}
	if (error instanceof NoSheetsSelectedError) {
		program.error(`${error.message} Run \`lca sheets\`.`);
	}
	if (error instanceof HeaderNotFoundError || error instanceof ParseError) {
		program.error(error.message);
	}
	throw error; // unexpected: show the full stack
}
