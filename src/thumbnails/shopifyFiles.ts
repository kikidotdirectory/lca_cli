// Upload files to Shopify, query for status

import "dotenv/config";
import { runQuery } from "../shopify.js";
import type { Thumbnail, UploadedThumbnail } from "./Thumbnail.js";

const fileCreateMutation = `
mutation fileCreate($files: [FileCreateInput!]!) {
	fileCreate(files: $files) {
		files {
			id
			fileStatus
			alt
			createdAt
			... on MediaImage {
				image {
					width
					height
				}
			}
		}
		userErrors {
			field
			message
		}
	}
}`;

const fileStatusQuery = `
query fileStatus($ids: [ID!]!) {
	nodes(ids: $ids) {
		... on MediaImage {
			id
			fileStatus
			fileErrors { code message details }
			alt
			image { url width height }
		}
	}
}
`;

type FileResponse = {
	id: string;
	fileStatus: "UPLOADED" | "PROCESSING" | "READY" | "FAILED";
	fileErrors: { code: string; message: string; details: string | null }[];
	alt: string;
	image: { url: string; width: number; height: number } | null;
};

async function waitForFilesReady(ids: string[]) {
	let pending = ids;
	const ready: FileResponse[] = [];
	const failed: FileResponse[] = [];

	for (let i = 0; i < 30 && pending.length; i++) {
		const res = await runQuery(fileStatusQuery, { ids: pending });
		const stillPending = [];

		for (const node of res.data.nodes as FileResponse[]) {
			if (node.fileStatus === "READY") ready.push(node);
			else if (node.fileStatus === "FAILED") failed.push(node);
			else stillPending.push(node.id);
		}

		pending = stillPending;

		process.stdout.write(`\r  shopify: ${ready.length} ready, ${failed.length} failed, ${pending.length} pending`);
		if (pending.length) await new Promise((r) => setTimeout(r, 2000)); // wait 2 seconds
	}

	return { ready, failed, timedOut: pending };
}

function chunk(array: Thumbnail[], size: number): Thumbnail[][] {
	const chunks = [];

	for (let i = 0; i < array.length; i += size) {
		chunks.push(array.slice(i, i + size));
	}
	return chunks;
}

export async function createShopifyFiles(thumbnails: Thumbnail[]): Promise<UploadedThumbnail[]> {
	const jobs = chunk(thumbnails, 200);
	const uploaded: UploadedThumbnail[] = [];

	for (const job of jobs) {
		const created = await runQuery(fileCreateMutation, {
			files: job.map((t) => ({
				alt: t.alt,
				contentType: "IMAGE",
				filename: t.fileName,
				originalSource: t.url,
				duplicateResolutionMode: "REPLACE",
			})),
		});

		const { userErrors } = created.data.fileCreate;
		if (userErrors.length) throw new Error(JSON.stringify(userErrors));

		const ids: string[] = created.data.fileCreate.files.map((f: { id: string }) => f.id);
		if (ids.length !== job.length) throw new Error(`expected ${job.length} files from shopify, got ${ids.length}`);

		// fileCreate returns files in the same order as the input
		uploaded.push(...job.map((t, i) => ({ ...t, gid: ids[i]! })));

		const { ready, failed, timedOut } = await waitForFilesReady(ids);
		console.log(`${ready.length} ready, ${failed.length} failed, ${timedOut.length} timed out`);

		if (failed.length) {
			const lines = failed.flatMap((f) => f.fileErrors.map((e) => `${e.code}\n${e.message}: ${e.details}`)).join("\n");
			console.error(`Failed (${failed.length}):\n${lines}`);
		}
	}

	return uploaded;
}
