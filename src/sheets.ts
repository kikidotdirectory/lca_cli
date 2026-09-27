import { type sheets_v4 } from "@googleapis/sheets";
import { checkbox } from "@inquirer/prompts";
import fs from "node:fs";

import { type SheetRows, type SheetValues } from "./auth.js";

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

const requiredValues = ["SKU", "Subject", "Verified", "Address", "Longitude", "Latitude", "Status"] as const;
type RequiredValue = (typeof requiredValues)[number];

// row index of the header row, and the column index of each required header
type SheetHeader = { _row: number; values: Record<RequiredValue, number> };

function getHeaderIndexes(rows: SheetRows): SheetHeader {
	const searchLimit = 15; // arbitrary limit to search

	for (const [rowIndex, row] of rows.slice(0, searchLimit).entries()) {
		const values: Partial<Record<RequiredValue, number>> = {};
		const missing: RequiredValue[] = [];

		for (const value of requiredValues) {
			const index = row.indexOf(value);
			if (index === -1) missing.push(value);
			else values[value] = index;
		}

		if (missing.length === requiredValues.length) continue; // not the header row
		if (missing.length > 0) {
			throw new HeaderNotFoundError(
				`Header row ${rowIndex + 1} is missing: ${missing.map((v) => `"${v}"`).join(", ")}`,
			);
		}

		return { _row: rowIndex, values: values as Record<RequiredValue, number> }; // nothing missing, so every key is set
	}

	throw new HeaderNotFoundError(`Could not find a header row in the first ${searchLimit} rows.`);
}

type Sketch = {
	_row: number;
	SKU: string | undefined;
	Subject: string | undefined;
	Verified: string | undefined;
	Address: string | undefined;
	Longitude: number | undefined;
	Latitude: number | undefined;
};

function filterCompletedSketches(header: SheetHeader, rows: SheetRows) {
	const completed: Sketch[] = [];
	const deformed: Sketch[] = [];
	for (let i = header._row + 1; i < rows.length; i++) {
		const row = rows?.[i];
		if (!row) continue;

		const status = row[header.values.Status];
		if (status !== "Completed") continue;

		// skip rows that already have coordinates
		if (row[header.values.Latitude] && row[header.values.Longitude]) continue;

		const sketch: Sketch = {
			_row: i + 1, // Google sheets is 1-indexed
			SKU: row[header.values.SKU],
			Subject: row[header.values.Subject],
			Verified: row[header.values.Verified],
			Address: row[header.values.Address],
			Longitude: undefined,
			Latitude: undefined,
		};
		if (!sketch.SKU || !sketch.Subject) {
			deformed.push(sketch);
			continue;
		}
		completed.push(sketch);
	}
	return { completed, deformed };
}

export async function getCompletedSketches(sheetValues: SheetValues) {
	const skipped: string[] = [];
	const allCompleted: Sketch[] = [];
	const allDeformed: { city: string; sketches: Sketch[] }[] = [];

	for (const [city, sketches] of Object.entries(sheetValues)) {
		let header;
		try {
			header = getHeaderIndexes(sketches);
			const { completed, deformed } = filterCompletedSketches(header, sketches);
			allCompleted.push(...completed);
			if (deformed.length > 0) {
				allDeformed.push({ city, sketches: deformed });
			}
		} catch (error) {
			// bad header row: skip this sheet, report it once everything else is done
			if (error instanceof HeaderNotFoundError) {
				skipped.push(`"${city}": ${error.message}`);
				continue;
			}
			throw error;
		}
	}

	if (skipped.length > 0) {
		console.warn(`\nSkipped ${skipped.length} sheet(s):`);
		for (const message of skipped) console.warn(`  - ${message}`);
	}

	console.log(allCompleted.length);
	console.log(allDeformed.length);
}
