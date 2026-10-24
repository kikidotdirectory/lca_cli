import { stringify } from "csv/sync";
import type { ParsedSketch } from "./sheets.js";
import type { UploadedThumbnail } from "./thumbnails/Thumbnail.js";
import { slugify } from "./utilities.js";

const SMALL_PRICE = 72;
const LARGE_PRICE = 172;

const thumbnail = "product.metafields.custom.thumbnail";
const columns = [
	"Title",
	"URL handle",
	"Collection",
	"Product category",
	"Option1 name",
	"Option1 value",
	"SKU",
	"Price",
];

export function buildShopifyImport(items: ParsedSketch[]): string {
	return stringify(
		items.flatMap((sketch) => {
			const handle = slugify(sketch.City) + "/" + slugify(sketch.Subject);
			return [
				{
					"Title": sketch.Subject,
					"URL handle": handle,
					"Collection": sketch.City,
					"Product category": "Home & Garden > Decor > Artwork > Posters, Prints, & Visual Artwork > Prints",
					"Option1 name": "Size",
					"Option1 value": "Small",
					"SKU": sketch.SKU,
					"Price": SMALL_PRICE,
				},
				{
					"URL handle": handle,
					"Option1 value": "Large",
					"SKU": `${sketch.SKU}-L`,
					"Price": LARGE_PRICE,
				},
			];
		}),
		{ header: true, columns },
	);
}
