#!/usr/bin/env node
import "dotenv/config";
import { Command } from "commander";
import { writeFile } from "node:fs/promises";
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
import { splitList } from "./utilities.js";

const program: Command = new Command();

program
	.name("lca")
	.description("lingchen-art CLI")
	.version("1.0.0");

function getSpreadsheetId(): string {
	const id = process.env.SPREADSHEET_ID;
	if (!id) program.error("Please set SPREADSHEET_ID in .env"); // exits
	return id;
}

program
	.command("login")
	.action(login);

program
	.command("sheetselect")
	.action(async () => {
		const id = getSpreadsheetId();
		const gateway = await createSheetsGateway(id);
		await selectSheets(await gateway.sheetsList());
	});

// empty list = all, matching filterSheetsByLocation
program
	.command("build")
	.description("Import sketches from locations and build outputs for platforms.")
	.argument("[locations...]", "Locations to import, e.g. `jc` or `nyc,hoboken` (default: all)")
	.option("-r, --refresh", "refresh cache data")
	.action(async (locationArgs: string[], opts) => {
		const locations = locationArgs.flatMap(splitList);
		const spreadsheetId = getSpreadsheetId();

		const gateway = await createSheetsGateway(spreadsheetId);
		const selectedSheets = filterSheetsByLocation(await getSelectedSheets(), locations);
		const sheetContents = await cached(
			["sheets", spreadsheetId, [...selectedSheets].sort()],
			10 * 60 * 1000, // 10 min
			() => gateway.getSheets(selectedSheets),
			{ refresh: opts.refresh },
		);
		const sketches = filterSketchesByType(
			await getCompletedSketches(sheetContents, { write: false }),
		);

		await writeFile("dist/shopify-import.csv", buildShopifyImport(sketches), { flag: "w+" });
	});

program
	.command("thumbnails")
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
		program.error(`${error.message} Run \`lca sheetselect\`.`);
	}
	if (error instanceof HeaderNotFoundError || error instanceof ParseError) {
		program.error(error.message);
	}
	throw error; // unexpected: show the full stack
}
