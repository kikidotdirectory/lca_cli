import { type sheets_v4 } from "@googleapis/sheets";
import { checkbox } from "@inquirer/prompts";
import fs from "node:fs";
import path from "node:path";

import { type SheetRows, type SheetValues } from "./auth.js";

import { completedSketchesPath, selectedSheetsPath } from "./config.js";
import { HeaderNotFoundError, NoSheetsSelectedError } from "./errors.js";

export async function selectSheets(sheetsList: sheets_v4.Schema$Sheet[]) {
	// build sheetslist into `name: id` pairs
	const sheetIdList: Record<string, number> = {};
	for (const { properties } of sheetsList) {
		if (properties?.title != null && properties.sheetId != null) {
			sheetIdList[properties.title] = properties.sheetId;
		}
	}

	// pre-check whatever was chosen last time
	const previous = new Set((await readSelectedSheets()).map((s) => s.name));

	let selectedSheets;
	try {
		selectedSheets = await checkbox(
			{
				message: "Select sheets",
				choices: Object.entries(sheetIdList).map(([name, id]) => ({
					name,
					value: { name, id },
					checked: previous.has(name),
				})),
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
		const shownPath = path.relative(process.cwd(), selectedSheetsPath);
		console.log(`Saved ${selectedLength} sheets to ${shownPath}`);
	}
}

type SelectedSheet = { id: number; name: string };

// [] when `lca sheets` has never been run
async function readSelectedSheets(): Promise<SelectedSheet[]> {
	try {
		return JSON.parse(await fs.promises.readFile(selectedSheetsPath, "utf8"));
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
		throw error;
	}
}

export async function getSelectedSheets(): Promise<string[]> {
	const selected = await readSelectedSheets();
	if (selected.length === 0) {
		throw new NoSheetsSelectedError("No sheets selected.");
	}
	const sheetNames = selected.map((s) => s.name);
	return sheetNames;
}

// todo: add proper errors
// keep only the selected sheets named in `locations`; no locations = keep all
export function filterSheetsByLocation(sheetNames: string[], locations: string[] = []): string[] {
	if (locations.length === 0) return sheetNames;
	const filtered = sheetNames.filter((name) => locations.includes(name.toLowerCase()));
	if (filtered.length === 0) throw Error("No selected locations match the locations passed in.");
	return filtered;
}

// todo: add more types
const sketchTypeAliases = {
	"bu": ["bu", "business"],
	"lm": ["lm", "landmark"],
	"mu": ["mu", "mural"],
} as const;
type SketchType = keyof typeof sketchTypeAliases;
const sketchTypeLookup = new Map<string, SketchType>(
	Object.entries(sketchTypeAliases)
		.flatMap(([type, aliases]) => aliases.map((alias) => [alias.toLowerCase(), type as SketchType])),
);

function parseSketchType(input: string): SketchType {
	const type = sketchTypeLookup.get(input.trim().toLowerCase());
	if (!type) {
		const accepted = [...sketchTypeLookup.keys()].map((k) => `"${k}"`).join(", ");
		throw new Error(`Unknown sketch type "${input}". Accepted: ${accepted}`);
	}
	return type;
}

function typeFromSku(sku: string): SketchType | undefined {
	const segment = sku.split("-")[1];
	return segment ? sketchTypeLookup.get(segment.toLowerCase()) : undefined;
}

export function filterSketchesByType(sketches: ParsedSketch[], types: string[] = []): ParsedSketch[] {
	if (types.length === 0) return sketches;
	const wanted = new Set(types.map(parseSketchType));
	return sketches.filter((sketch) => {
		const type = typeFromSku(sketch.SKU);
		return type !== undefined && wanted.has(type);
	});
}

const requiredValues = ["SKU", "Subject", "Status"] as const;
type RequiredValue = (typeof requiredValues)[number];

// read when the sheet has them, but a sheet without them is still valid
const optionalValues = ["Verified", "Address", "Out", "Longitude", "Latitude"] as const;
type OptionalValue = (typeof optionalValues)[number];

// row index of the header row, and the column index of each header found
type SheetHeader = {
	_row: number;
	values: Record<RequiredValue, number> & Partial<Record<OptionalValue, number>>;
};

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

		const optional: Partial<Record<OptionalValue, number>> = {};
		for (const value of optionalValues) {
			const index = row.indexOf(value);
			if (index !== -1) optional[value] = index;
		}

		// nothing required is missing, so every required key is set
		return { _row: rowIndex, values: { ...(values as Record<RequiredValue, number>), ...optional } };
	}

	throw new HeaderNotFoundError(`Could not find a header row in the first ${searchLimit} rows.`);
}

export type Sketch = {
	_row: number;
	City: string;
	Out: boolean | undefined; // undefined when the sheet has no Out column
	SKU: string | undefined;
	Subject: string | undefined; // sheet name
	Verified: string | undefined;
	Address: string | undefined;
	Longitude: number | undefined;
	Latitude: number | undefined;
};

// a Sketch with SKU and Subject guaranteed present
export type ParsedSketch = Sketch & {
	SKU: string;
	Subject: string;
};

// Takes a header ond rows to build all the completed sketches. If any are
// marked completed but missing required fields, they are 'deformed' and will
// throw a warning for manual review.
function filterCompletedSketches(city: string, header: SheetHeader, rows: SheetRows) {
	const completed: ParsedSketch[] = [];
	const deformed: Sketch[] = [];
	for (let i = header._row + 1; i < rows.length; i++) {
		const row = rows?.[i];
		if (!row) continue;

		const status = row[header.values.Status];
		if (status !== "Completed") continue;

		// skip rows that already have coordinates
		const { Latitude, Longitude, Verified, Address, Out } = header.values;
		if (Latitude !== undefined && Longitude !== undefined && row[Latitude] && row[Longitude]) continue;

		const sketch: Sketch = {
			_row: i + 1, // Google sheets is 1-indexed
			City: city,
			SKU: row[header.values.SKU]?.trim(), // stray spaces break SKU lookups in Shopify
			Subject: row[header.values.Subject],
			Out: Out === undefined ? undefined : row[Out]?.trim().toUpperCase() === "TRUE", // the API returns checkboxes as strings
			Verified: Verified === undefined ? undefined : row[Verified],
			Address: Address === undefined ? undefined : row[Address],
			Longitude: undefined,
			Latitude: undefined,
		};
		if (!sketch.SKU || !sketch.Subject) {
			deformed.push(sketch);
			continue;
		}
		completed.push(sketch as ParsedSketch);
	}
	return { completed, deformed };
}

type buildSheetsParams = { write?: boolean };

// Completed sketches have a column of Status to row of Completed, which this
// function finds and returns. Since the input sheets can be messy, it searches
// for the header row rather than simply taking the first one, throwing an
// error if it cannot find one.
export async function getCompletedSketches(
	sheetValues: SheetValues,
	params: buildSheetsParams,
): Promise<ParsedSketch[]> {
	const skipped: string[] = [];
	const allCompleted: ParsedSketch[] = [];
	const allDeformed: { city: string; sketches: Sketch[] }[] = [];

	for (const [city, sketches] of Object.entries(sheetValues)) {
		let header;
		try {
			header = getHeaderIndexes(sketches);
			const { completed, deformed } = filterCompletedSketches(city, header, sketches);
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

	// If any rows are marked as status completed but are missing mandatory fields, they are logged as warnings here.
	if (allDeformed.length > 0) {
		console.warn(`\nSkipped completed rows missing SKU or Subject:`);
		for (const { city, sketches } of allDeformed) {
			console.warn(`  - "${city}": row(s) ${sketches.map((s) => s._row).join(", ")}`);
		}
	}

	if (params.write) {
		await fs.promises.writeFile(completedSketchesPath, JSON.stringify(allCompleted, null, 2));
		console.log(`\nSaved ${allCompleted.length} completed sketch(es) to ${completedSketchesPath}`);
	}

	return allCompleted;
}
