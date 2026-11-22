// "a,b" -> ["a", "b"]
export function splitList(value: string): string[] {
	return value.split(",").map((s) => s.trim()).filter(Boolean);
}

// lets a repeatable option accept `-o a,b` and `-o a -o b`
export function collectList(value: string, previous: string[]): string[] {
	return [...previous, ...splitList(value)];
}

// 45_000 -> "45s", 240_000 -> "4 min"
export function formatAge(ms: number): string {
	const seconds = Math.round(ms / 1000);
	if (seconds < 60) return `${seconds}s`;
	return `${Math.round(seconds / 60)} min`;
}

// "Café du Monde!" -> "cafe-du-monde"
export function slugify(value: string): string {
	return value
		.normalize("NFKD")
		.replace(/[̀-ͯ]/g, "") // strip accents
		.toLowerCase()
		.replace(/['’]/g, "") // "joe's" -> "joes", not "joe-s"
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
}
