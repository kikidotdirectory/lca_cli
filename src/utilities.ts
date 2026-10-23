// "a,b" -> ["a", "b"]
export function splitList(value: string): string[] {
	return value.split(",").map((s) => s.trim()).filter(Boolean);
}

// lets a repeatable option accept `-o a,b` and `-o a -o b`
export function collectList(value: string, previous: string[]): string[] {
	return [...previous, ...splitList(value)];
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
