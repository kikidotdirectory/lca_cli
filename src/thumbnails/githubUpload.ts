import "dotenv/config";
import path from "node:path";
import { type SimpleGit, simpleGit } from "simple-git";

export async function syncThumbnails() {
	const repoRelPath = process.env.ASSETS_REPO_DIR;
	if (!repoRelPath) throw new Error("ASSETS_REPO_DIR is not set");
	const repoPath = path.join(process.cwd(), repoRelPath);
	let today = new Date().toISOString().slice(0, 10);

	const git: SimpleGit = simpleGit({ baseDir: repoPath });
	await git.pull("origin", "main", { "--rebase": "true" });
	await git.add(".");
	await git.commit(`thumbnails sync: ${today}`);
	await git.push();
}
