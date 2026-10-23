import "dotenv/config";
import path from "node:path";
import { type SimpleGit, simpleGit } from "simple-git";

export async function pushAssets() {
	const repoRelPath = process.env.ASSETS_REPO_DIR;
	if (!repoRelPath) throw new Error("ASSETS_REPO_DIR is not set");
	const repoPath = path.join(process.cwd(), repoRelPath);
	let today = new Date().toISOString().slice(0, 10);

	const git: SimpleGit = simpleGit({ baseDir: repoPath });
	await git.add(".");
	if (!(await git.status()).isClean()) await git.commit(`thumbnails sync: ${today}`);
	await git.pull("origin", "main", { "--rebase": "true" });
	await git.push();
	return git.revparse("HEAD");
}

async function getLatestPagesBuild() {
	const token = process.env.GITHUB_ACCESS_TOKEN;

	// todo: instead of hardcoding github link, set repo url in .env
	const response = await fetch("https://api.github.com/repos/kikidotdirectory/lca_assets/pages/builds/latest", {
		headers: {
			Accept: "application/vnd.github+json",
			Authorization: `Bearer ${token}`,
			"X-GitHub-Api-Version": "2026-03-10",
		},
	});
	if (!response.ok) throw new Error(`github pages status ${response.status}: ${await response.text()}`);
	return response.json() as Promise<{ status: "queued" | "building" | "built" | "errored"; commit: string }>;
}

// polls until the pages build for commitSha is live; without a sha, waits for whatever build is latest
export async function waitForPagesBuild(commitSha?: string) {
	for (let i = 0; i < 30; i++) {
		const res = await getLatestPagesBuild();
		// right after a push, "latest" can still be the previous build, so match the commit
		const isOurBuild = !commitSha || res.commit === commitSha;

		if (isOurBuild && res.status === "built") return;
		if (isOurBuild && res.status === "errored") throw new Error(`github pages build failed for ${res.commit}`);

		process.stdout.write(`\r  pages: ${isOurBuild ? res.status : "waiting for build to start"} (${i + 1}/30)`);
		await new Promise((r) => setTimeout(r, 10000)); // wait 10 seconds
	}
	throw new Error("timed out waiting for github pages build");
}
