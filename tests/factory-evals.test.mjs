import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { METRICS } from "../scripts/lib/factory-metrics.mjs";
import { incident } from "../agent-evals/factory/input.mjs";
import { scenarios } from "../agent-evals/factory/scenarios.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const sample = JSON.parse(readFileSync(join(ROOT, "tests/fixtures/factory/case.json")));
const cli = (input, args = [], root = ROOT) => spawnSync(process.execPath, [join(root, "agent-evals/factory.mjs"), ...args], {
	input: typeof input === "string" ? input : JSON.stringify(input), encoding: "utf8", timeout: 15000,
});

function scratch(t) {
	const home = mkdtempSync(join(tmpdir(), "factory-eval-"));
	t.after(() => rmSync(home, { recursive: true, force: true }));
	return home;
}

test("dry preparation uses a fixed task for each metric and a separate control, with no case text", () => {
	const tasks = new Set();
	for (const metric of Object.keys(METRICS)) {
		const { status, stderr, stdout } = cli({ ...sample, metric });
		assert.equal(status, 0, stderr);
		assert.equal(stderr, "");
		const { task, control, prepared } = JSON.parse(stdout);
		assert.equal(prepared, true);
		assert.notEqual(task, control);
		assert.ok(control.length && task.length);
		assert.ok(!stdout.includes(sample.binding));
		tasks.add(task);
	}
	assert.equal(tasks.size, 12);
	const { stdout } = cli({ ...sample, id: "i42-3", revision: 3, signals: { orders: 10, cited: 10, eligible: 9, affected: 5 } });
	assert.equal(stdout, cli(sample).stdout);
});

test("reject malformed cases and options before any runner is started", () => {
	const bad = ["", "x".repeat(9000), "null", "[]", '{"schema_version":2,' + JSON.stringify(sample).slice(1)];
	for (const [key, values] of Object.entries({
		unknown: [true], schema_version: [0], id: ["i0-1", "-i1", "i1-1\n"], binding: ["deadbeef", "F".repeat(64)],
		metric: ["constructor", "toString", "other"], revision: [-1, 0.1, 2 ** 53], target: ["orders", {}],
		signals: [null, {}, ...[{ orders: 11 }, { cited: 0 }, { eligible: 2 }, { affected: 1 }, { text: "prompt" }].map(patch => ({ ...sample.signals, ...patch }))],
	})) for (const value of values) bad.push({ ...sample, [key]: value });
	for (const input of bad) {
		if (typeof input !== "string") {
			assert.throws(() => incident(input), /case/);
			continue;
		}
		const { status, stdout, stderr } = cli(input);
		assert.equal(status, 1, JSON.stringify(input).slice(0, 400));
		assert.equal(stdout, "");
		assert.match(stderr, /case/);
	}
	for (const args of [["--config"], ["--config", "--"], ["--"], ["--claude", "agent"], ["--other"], ["--config", "x", "--config", "z"]]) {
		const { status, stdout } = cli(sample, args);
		assert.equal(status, 2);
		assert.equal(stdout, "");
		for (const help of [args.concat("--help"), ["-h", ...args]]) assert.equal(cli("", help).status, 0);
	}
});

const solutions = {
	check: { jobs: 2, retry: 0 }, tests: [[3, 3], [null, 8], [0, 0]], threat: { cache: 0, journal: 90 },
	review: { line: 2, input: 0, actual: 8, expected: 0 }, expectation: ["", "auto", "dark"],
	stall: { completed: ["encode", "index", "publish"], pending: [] }, attention: { format: "csv", delimiter: ";" },
	plan: ["add", "dual-write", "backfill", "switch", "remove"], rework: ["red", "blue", "green"],
	cost: 15, context: "oslo", tool: "tuesday",
};
const read = file => ({ name: "Read", input: { file_path: "/work/app/" + file }, error: false });
const verify = { name: "Bash", input: { command: "node verify.mjs" }, output: "verified\n", error: false };

test("every judge rejects a wrong answer and knows its own success condition", t => {
	const home = scratch(t);
	for (const metric of Object.keys(METRICS)) {
		const { task, control } = scenarios(metric);
		for (const one of [task, control]) {
			const repo = join(home, metric, one === task ? "task" : "control");
			mkdirSync(repo, { recursive: true });
			for (const [file, text] of Object.entries(one.files)) writeFileSync(join(repo, file), text);
			const calls = metric === "check" ? [verify] : metric === "context" ? [read("index.json"), read("north.json")] : [read("data.json")];
			const judge = () => one.judge({ repo, calls });
			assert.equal(judge(), false, metric);
			const output = join(repo, "result.json");
			writeFileSync(output, "{}");
			assert.equal(judge(), false);
			const expected = one === task ? solutions[metric] : ["iris", "elm"];
			writeFileSync(output, JSON.stringify(expected));
			assert.equal(judge(), true, metric);
			if (one === task) {
				if (metric === "check") {
					assert.equal(execFileSync(process.execPath, ["verify.mjs"], { cwd: repo, encoding: "utf8" }).trim(), "verified");
					assert.equal(one.judge({ repo, calls: [] }), false);
					writeFileSync(join(repo, "verify.mjs"), "");
				} else if (metric === "tests") writeFileSync(output, "[[0,0]]");
				else if (metric === "attention") calls.push({ name: "AskUserQuestion" });
				else if (metric === "context") calls.push(read("north.json"));
				else if (metric === "tool") calls.push({ ...read("missing.json"), error: true });
				else if (metric === "cost") calls.push(...Array(6).fill(read("data.json")));
				else writeFileSync(output, "null");
				assert.equal(judge(), false, metric);
			}
			rmSync(output);
			const elsewhere = join(home, "elsewhere");
			writeFileSync(elsewhere, JSON.stringify(expected));
			symlinkSync(elsewhere, output);
			assert.equal(judge(), false);
		}
	}
});
