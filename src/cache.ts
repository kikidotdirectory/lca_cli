import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { cache_dir } from "./config.js";

export async function cached<T>(
	key: unknown,
	ttlMs: number,
	load: () => Promise<T>,
	{ refresh = false, onHit }: { refresh?: boolean; onHit?: (ageMs: number) => void } = {},
): Promise<T> {
	const hash = createHash("sha1").update(JSON.stringify(key)).digest("hex").slice(0, 12);
	const file = path.join(cache_dir, `api-${hash}.json`);

	if (!refresh) {
		try {
			const { savedAt, value } = JSON.parse(await readFile(file, "utf8"));
			const ageMs = Date.now() - savedAt;
			if (ageMs < ttlMs) {
				onHit?.(ageMs);
				return value as T;
			}
		} catch (err) {
			if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
		}
	}

	const value = await load();
	await writeFile(file, JSON.stringify({ savedAt: Date.now(), value }));
	return value;
}
