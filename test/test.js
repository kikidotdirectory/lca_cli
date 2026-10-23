const failed = [{
	error: "error",
	name: "text",
}, {
	error: "error",
	name: "text",
}, {
	error: "error",
	name: "text",
}];
if (failed.length) {
	const lines = failed.map((f) => `  ${f.name}: ${f.error}`).join("\n");
	console.error(`Failed (${failed.length}):\n${lines}`);
}
