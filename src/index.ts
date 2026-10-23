#!/usr/bin/env node
import "dotenv/config";
import { Command } from "commander";
import { writeFile } from "node:fs/promises";
import { createSheetsGateway, login } from "./auth.js";
import { buildShopifyImport } from "./build-exports.js";
import {
	HeaderNotFoundError,
	NoAccessError,
	NoSheetsSelectedError,
	NotLoggedInError,
	ParseError,
	SpreadsheetNotFoundError,
} from "./errors.js";
import { uploadThumbnails } from "./fileUpload.js";
import { filterSheetsByLocation, filterSketchesByType, getCompletedSketches, getSelectedSheets } from "./sheets.js";
import { selectSheets } from "./sheets.js";
import { makeAllThumbnails, type Thumbnail } from "./thumbnails.js";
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
	.action(async (locationArgs: string[]) => {
		const locations = locationArgs.flatMap(splitList);

		const gateway = await createSheetsGateway(getSpreadsheetId());
		const selectedSheets = filterSheetsByLocation(await getSelectedSheets(), locations);
		const sheetContents = await gateway.getSheets(selectedSheets);
		const sketches = filterSketchesByType(
			await getCompletedSketches(sheetContents, { write: false }),
		);
		const thumbnails: Thumbnail[] = await makeAllThumbnails();
		uploadThumbnails(thumbnails);

		await writeFile("dist/shopify-import.csv", buildShopifyImport(sketches, thumbnails), { flag: "w+" });
	});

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
