import { type sheets_v4 } from "@googleapis/sheets";
import { checkbox } from "@inquirer/prompts";
import fs from "node:fs";

import { type SheetValues } from "./auth.js";

import { selectedSheetsPath } from "./config.js";
import { HeaderNotFoundError, NoSheetsSelectedError } from "./errors.js";

export async function selectSheets(sheetsList: sheets_v4.Schema$Sheet[]) {
	// build sheetslist into `name: id` pairs
	const sheetIdList: Record<string, number> = {};
	for (const { properties } of sheetsList) {
		if (properties?.title != null && properties.sheetId != null) {
			sheetIdList[properties.title] = properties.sheetId;
		}
	}

	let selectedSheets;
	try {
		selectedSheets = await checkbox(
			{
				message: "Select sheets",
				choices: Object.entries(sheetIdList).map(([name, id]) => ({ name, value: { name, id } })),
			},
		);
	} catch (error) {
		// ExitPromptError = Ctrl+C
		if (error instanceof Error && (error.name === "ExitPromptError")) {
			return;
		}
		throw error;
	}

	const selectedLength = selectedSheets.length;

	if (selectedLength === 0) {
		console.log("No sheets selected, cancelling.");
		return;
	} else {
		await fs.promises.writeFile(selectedSheetsPath, JSON.stringify(selectedSheets, null, 2));
		console.log(`Saved ${selectedLength} entries to ./selected-sheets.json`);
	}
}

type SelectedSheet = { id: string; name: string };
export async function getSelectedSheets(): Promise<string[]> {
	let raw: string;
	try {
		raw = await fs.promises.readFile(selectedSheetsPath, "utf8");
	} catch (error) {
		// ENOENT = `lca sheetselect` has never been run
		if ((error as NodeJS.ErrnoException).code === "ENOENT") {
			throw new NoSheetsSelectedError("No sheets selected.");
		}
		throw error;
	}
	const selected: SelectedSheet[] = JSON.parse(raw);
	if (selected.length === 0) {
		throw new NoSheetsSelectedError("No sheets selected.");
	}
	const sheetNames = selected.map((s) => s.name);
	return sheetNames;
}

function getHeaderIndexes(sheetName: string, sheetValues: string[][]) {
	const searchLimit = 15; // arbitrary limit to search
	const requiredValues = ["SKU", "Subject", "Verified", "Longitude", "Latitude", "Status"];

	for (const [rowIndex, row] of sheetValues.slice(0, searchLimit).entries()) {
		const values: Record<string, number> = {};
		const missing: string[] = [];

		for (const value of requiredValues) {
			const index = row.indexOf(value);
			if (index === -1) missing.push(value);
			else values[value] = index;
		}

		if (missing.length === requiredValues.length) continue; // not the header row
		if (missing.length > 0) {
			throw new HeaderNotFoundError(
				`Header row ${rowIndex + 1} of "${sheetName}" is missing: ${missing.map((v) => `"${v}"`).join(", ")}`,
			);
		}

		return { _row: rowIndex, values };
	}

	throw new HeaderNotFoundError(`Could not find a header row in the first ${searchLimit} rows of "${sheetName}".`);
}

export async function getCompletedSketches(sheetValues: SheetValues) {
	Object.entries(sheetValues).forEach(([city, sketches]) => {
		console.log(getHeaderIndexes(city, sketches));
	});
}
