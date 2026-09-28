#!/usr/bin/env node
import "dotenv/config";
import { Command } from "commander";
import { createSheetsGateway, login } from "./auth.js";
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

program
	.command("buildsheets")
	.option("-w --write", "Whether or not to write output to file.")
	.option("-g --geocode", "Whether or not to geocode output.")
	.option("-l --locations <locations...>", "Only get from these locations:", [])
	.option("-t --types <types...>", "Only include these subject types:", [])
	.action(async (options) => {
		if (options.types.length !== 0) {}
		const gateway = await createSheetsGateway(getSpreadsheetId());
		const selectedSheets = filterSheetsByLocation(await getSelectedSheets(), options.locations);
		const sheetContents = await gateway.getSheets(selectedSheets);
		const sketches = filterSketchesByType(
			await getCompletedSketches(sheetContents, { write: options.write }),
			options.types,
		);
		console.log(sketches);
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
