import "dotenv/config";
import { execFile } from "node:child_process";
import { runQuery } from "../shopify.js";
import type { Thumbnail } from "./buildThumbnails.js";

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

async function waitForFiles(ids: string[]) {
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
		if (pending.length) await new Promise((r) => setTimeout(r, 2000)); // wait 2 seconds
	}

	return { ready, failed, timedOut: pending };
}

function chunk(array: Thumbnail[], size: number): Thumbnail[][] {
	const chunks = [];

	while (array.length > size) {
		chunks.push(array.splice(0, size));
	}
	chunks.push(array);
	return chunks;
}

export async function uploadThumbnails(thumbnails: Thumbnail[]) {
	const jobs = chunk(thumbnails, 200);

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

		const ids = created.data.fileCreate.files.map((f: { id: string }) => f.id);

		const { ready, failed, timedOut } = await waitForFiles(ids);
		console.log(`${ready.length} ready, ${failed.length} failed, ${timedOut.length} timed out`);

		if (failed.length) {
			const lines = failed.flatMap((f) => f.fileErrors.map((e) => `${e.code}\n${e.message}: ${e.details}`)).join("\n");
			console.error(`Failed (${failed.length}):\n${lines}`);
		}
	}
}

async function checkPagesStatus() {
	const token = process.env.GITHUB_ACCESS_TOKEN;

	// todo: instead of hardcoding github link, set repo url in .env
	const response = await fetch("https://api.github.com/repos/kikidotdirectory/lca_assets/pages/builds/latest", {
		headers: {
			Accept: "application/vnd.github+json",
			Authorization: `Bearer ${token}`,
			"X-GitHub-Api-Version": "2026-03-10",
		},
	});
	return response.json();
}
