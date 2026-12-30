// one-off: removes *_thumbnail images from product media without deleting the files
// (the custom.thumbnail metafield still references them)
//
// dry run:  pnpm exec tsx scripts/detach-thumbnail-media.ts
// apply:    pnpm exec tsx scripts/detach-thumbnail-media.ts --apply
import "dotenv/config";
import { runQuery } from "../src/shopify.js";

const apply = process.argv.includes("--apply");

const productsMediaQuery = `
query productsMedia($after: String) {
	products(first: 100, after: $after) {
		pageInfo { hasNextPage endCursor }
		nodes {
			id
			title
			media(first: 50) {
				nodes {
					id
					... on MediaImage { image { url } }
				}
			}
		}
	}
}`;

const fileDetachMutation = `
mutation detach($files: [FileUpdateInput!]!) {
	fileUpdate(files: $files) {
		files { id }
		userErrors { field message code }
	}
}`;

type ProductNode = {
	id: string;
	title: string;
	media: { nodes: { id: string; image?: { url: string } | null }[] };
};

const detach: { id: string; referencesToRemove: string[] }[] = [];
let after: string | null = null;

do {
	const res = await runQuery(productsMediaQuery, { after });
	const { nodes, pageInfo } = res.data.products as {
		nodes: ProductNode[];
		pageInfo: { hasNextPage: boolean; endCursor: string };
	};

	for (const product of nodes) {
		for (const media of product.media.nodes) {
			const fileName = media.image?.url.split("?")[0]?.split("/").pop() ?? "";
			if (!fileName.includes("_thumbnail")) continue;

			console.log(`${product.title}: ${fileName}`);
			detach.push({ id: media.id, referencesToRemove: [product.id] });
		}
	}

	after = pageInfo.hasNextPage ? pageInfo.endCursor : null;
} while (after);

console.log(`found ${detach.length} thumbnail media attachments`);

if (!apply) {
	console.log("dry run, pass --apply to detach");
	process.exit(0);
}

for (let i = 0; i < detach.length; i += 100) {
	const res = await runQuery(fileDetachMutation, { files: detach.slice(i, i + 100) });
	const { userErrors } = res.data.fileUpdate;
	if (userErrors.length) throw new Error(JSON.stringify(userErrors));
	console.log(`detached ${Math.min(i + 100, detach.length)}/${detach.length}`);
}
