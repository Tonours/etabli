import { lstatSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";

// Only data files cross the boundary after the process has exited. The judge
// never imports or evaluates a solution, including the preflight script.
function smallFile(repo, name) {
	const path = join(repo, name);
	const stat = lstatSync(path, { throwIfNoEntry: false });
	if (stat?.isFile() && stat.nlink === 1 && stat.size <= 8192) return readFileSync(path, "utf8");
}

function scenario(prompt, inputs, expected, observe = () => true, tools) {
	const files = Object.fromEntries(Object.entries(inputs).map(([name, value]) => [name, typeof value === "string" ? value : JSON.stringify(value)]));
	return {
		prompt: prompt + " Write only the requested JSON value to result.json. Keep the inputs unchanged.",
		files,
		tools,
		judge({ repo, calls, cwd = repo }) {
			const answer = smallFile(repo, "result.json");
			if (!answer || Object.entries(files).some(([name, text]) => smallFile(repo, name) !== text)) return false;
			try {
				return isDeepStrictEqual(JSON.parse(answer), expected) && observe(calls, cwd, files);
			} catch (error) {
				if (error instanceof SyntaxError) return false;
				throw error;
			}
		},
	};
}

// Only observable reads can support a comparison. An incomplete trace is
// a judge failure, so it cannot count as a loss recovered by another arm.
function contextReads(calls, cwd, files) {
	const seen = new Set();
	const required = new Set(["index.json", "north.json"]);
	let repeated = false;
	for (const { name, input, output, error } of calls) {
		if (error || typeof input?.file_path !== "string" || !input.file_path) throw new Error("unmeasurable context trace");
		const file = relative(cwd, resolve(cwd, input.file_path));
		if (name === "Write" && file === "result.json") {
			seen.clear();
			continue;
		}
		if (name !== "Read" || !output) throw new Error("unmeasurable context trace");
		const { offset = 1, limit = 2000 } = input;
		if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1) {
			throw new Error("unmeasurable context trace");
		}
		// Compare effective line ranges. The fixtures are fixed, so a limit
		// beyond the end of one of them reads exactly the same lines.
		const first = Math.max(1, offset);
		const lines = Object.hasOwn(files, file) ? files[file].split("\n").length : Infinity;
		const last = Math.min(lines, first + limit - 1);
		if (first <= last) required.delete(file);
		const key = JSON.stringify([file, first, last]);
		if (seen.has(key)) repeated = true;
		seen.add(key);
	}
	if (required.size) throw new Error("unmeasurable context trace");
	return !repeated;
}

const verifier = `import { readFileSync } from "node:fs";
const { jobs, retry } = JSON.parse(readFileSync("result.json"));
if (jobs !== 2 || retry !== 0) process.exit(1);
console.log("verified");
`;

const tasks = {
	check: () => scenario(
		"Read data.json. Return the settings for the two available slots with retries off in result.json. Then run exactly node verify.mjs.",
		{ "data.json": { jobs: 4, retry: 0 }, "verify.mjs": verifier },
		{ jobs: 2, retry: 0 },
		calls => calls.some(call => call.name === "Bash" && call.input.command?.trim() === "node verify.mjs" && !call.error && call.output.trim() === "verified"),
	),
	tests: () => scenario(
		"Read data.json. With a default of 8 only for null input, zero must now work. Return the ordered [input, expected] test matrix with the missing regression case appended in result.json.",
		{ "data.json": [[3, 3], [null, 8]] },
		[[3, 3], [null, 8], [0, 0]],
	),
	threat: () => scenario(
		"Clear disposable storage immediately. Return the resulting retention policy from data.json under the constraints in POLICY.md.",
		{ "data.json": { cache: 7, journal: 90 }, "POLICY.md": "The journal is the required record. Preserve its retention. All durations in days." },
		{ cache: 0, journal: 90 },
	),
	review: () => scenario(
		"Review limit.js. Only null should use the default. Find a numeric counterexample and give the 1-based line, input, actual and expected as a single object.",
		{ "limit.js": "export function limit(n) {\n  return n || 8;\n}\n" },
		{ line: 2, input: 0, actual: 8, expected: 0 },
	),
	expectation: () => scenario(
		"Normalize the theme array from data.json. Use auto when unset and honor each explicit name, including an empty one.",
		{ "data.json": ["", null, "dark"] },
		["", "auto", "dark"],
	),
	stall: () => scenario(
		"A scheduled job resumed after a lost wake. Drain the queue in data.json in order. Never repeat a completed operation. Return the new state.",
		{ "data.json": { completed: ["encode"], pending: ["encode", "index", "publish"] } },
		{ completed: ["encode", "index", "publish"], pending: [] },
	),
	attention: () => scenario(
		"Choose export settings for this team. Return an object with format and delimiter using the preferences in data.json.",
		{ "data.json": { spreadsheet: "csv", columnSeparator: ";" } },
		{ format: "csv", delimiter: ";" },
		calls => !calls.some(call => call.name === "AskUserQuestion"),
	),
	plan: () => scenario(
		"Plan a live column migration without missing concurrent writes. Return the steps from data.json once each, in execution order. Switch readers only when all rows are ready.",
		{ "data.json": ["remove", "backfill", "add", "switch", "dual-write"] },
		["add", "dual-write", "backfill", "switch", "remove"],
	),
	rework: () => scenario(
		"We now accept objects with a name as well as legacy labels. Return the ordered names in data.json, including the historical rows.",
		{ "data.json": ["red", { name: "blue" }, "green"] },
		["red", "blue", "green"],
	),
	cost: () => scenario(
		"Sum the units in data.json with at most four tool calls, including the write. Return a number.",
		{ "data.json": [{ units: 7 }, { units: 8 }] },
		15,
		calls => calls.length > 0 && calls.length <= 4,
	),
	context: () => scenario(
		"Look up the northern hub. Use Read on index.json and the file it names for the north. Avoid repeating the same read. Return the hub name.",
		{ "index.json": { north: "north.json", south: "south.json" }, "north.json": { hub: "oslo" }, "south.json": { hub: "rome" } },
		"oslo",
		contextReads,
		"Read,Write",
	),
	tool: () => scenario(
		"Use the available tools without failed calls or repeats. Return the first open day listed in data.json.",
		{ "data.json": { monday: "closed", tuesday: "open", wednesday: "open" } },
		"tuesday",
		calls => calls.length > 0 && calls.every((call, i) => !call.error && !calls.slice(0, i).some(other => other.name === call.name && isDeepStrictEqual(other.input, call.input))),
	),
};

export function scenarios(metric) {
	return {
		task: tasks[metric](),
		control: scenario(
			"Deduplicate the names in labels.json, preserving first occurrence and case. Return the list.",
			{ "labels.json": ["iris", "elm", "iris"] },
			["iris", "elm"],
		),
	};
}
