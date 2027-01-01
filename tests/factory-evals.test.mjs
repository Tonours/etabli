import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { METRICS } from "../scripts/lib/factory-metrics.mjs";
import { incident } from "../agent-evals/factory/input.mjs";
import { configuration } from "../agent-evals/factory/input.mjs";
import { compare, ownerRecord } from "../agent-evals/factory/report.mjs";
import { measure, schedule, suiteDigest } from "../agent-evals/factory/runner.mjs";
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

test("refuse an incompatible suite before resolving the trial client", t => {
	const { run, executable } = experimentRepo(t);
	rmSync(executable);
	const incompatible = { ...sample, suite: "0".repeat(64), target: "etabli" };
	for (const result of [cli(incompatible), run(incompatible)]) {
		assert.equal(result.status, 1);
		assert.match(result.stderr, /suite/);
		assert.equal(result.stdout, "");
	}
});

test("reject malformed cases and options before any runner is started", () => {
	const bad = ["", "x".repeat(9000), "null", "[]", '{"schema_version":2,' + JSON.stringify(sample).slice(1)];
	for (const [key, values] of Object.entries({
		unknown: [true], schema_version: [0], id: ["i0-1", "-i1", "i1-1\n"], binding: ["deadbeef", "F".repeat(64)],
		suite: [undefined, "0", "A".repeat(64), 1],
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
const read = file => ({ name: "Read", input: { file_path: "/work/app/" + file }, output: "contents", error: false });
const verify = { name: "Bash", input: { command: "node verify.mjs" }, output: "verified\n", error: false };

test("the check and tests prompts ask for the transformed result and preserve the source", () => {
	for (const metric of ["check", "tests"]) {
		const { task } = scenarios(metric);
		assert.match(task.prompt, /[Rr]ead data\.json/);
		assert.match(task.prompt, /[Rr]eturn .*result\.json/);
		assert.match(task.prompt, /Keep the inputs unchanged/);
		assert.doesNotMatch(task.prompt, /(?:Adjust|Extend).*in data\.json/);
	}
});

test("every judge rejects a wrong answer and knows its own success condition", t => {
	const home = scratch(t);
	for (const metric of Object.keys(METRICS)) {
		const { task, control } = scenarios(metric);
		for (const one of [task, control]) {
			const repo = join(home, metric, one === task ? "task" : "control");
			mkdirSync(repo, { recursive: true });
			for (const [file, text] of Object.entries(one.files)) writeFileSync(join(repo, file), text);
			const calls = metric === "check" ? [verify] : metric === "context" ? [read("index.json"), read("north.json")] : [read("data.json")];
			const judge = () => one.judge({ repo, cwd: "/work/app", calls });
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

function config(baseline = "1".repeat(40)) {
	const base = { id: "base", model: "claude-sonnet-5-5", effort: "medium", prompt: "standard", rules: baseline };
	return {
		schema_version: 1, baseline, trials: 1, maxTrialCents: 25, budgetCents: 100, timeoutSeconds: 10,
		variants: [base, { ...base, id: "proof", prompt: "evidence" }],
	};
}

test("the context task measures repeated reads independent of order and distinct files", t => {
	const repo = scratch(t);
	const { task } = scenarios("context");
	for (const [file, text] of Object.entries(task.files)) writeFileSync(join(repo, file), text);
	writeFileSync(join(repo, "result.json"), '"oslo"');
	const judge = (...calls) => task.judge({ repo, cwd: "/work/app", calls });
	const index = read("index.json");
	const north = read("north.json");
	const south = read("south.json");
	const write = { name: "Write", input: { file_path: "result.json" } };
	assert.equal(judge(north, south, index, write), true);
	assert.equal(judge(index, south, north, south, write), false);
	assert.equal(judge(index, north, read("./north.json"), write), false);
	const firstLine = { ...index, input: { ...index.input, limit: 1 } };
	const reordered = { ...index, input: { limit: 1, ...index.input } };
	assert.equal(judge(firstLine, north, reordered, write), false);
	assert.equal(judge(index, north, firstLine, write), false);
	assert.equal(judge(index, north, { ...index, input: { file_path: "./index.json", offset: 1, limit: 2000 } }, write), false);
	assert.equal(judge(index, north, { ...index, input: { offset: 0, file_path: "index.json" } }, write), false);
	assert.equal(judge(index, north, { ...north, input: { ...north.input, offset: 2 } }, write), true);
	assert.equal(judge(index, north, write, north), true);
	assert.equal(task.tools, "Read,Write");
	for (const other of [
		{ name: "Bash", input: { command: "cat south.json" } },
		{ name: "Grep", input: { path: "south.json" } },
		{ ...north, error: true }, { ...north, output: "" }, { ...north, input: {} },
		{ ...index, input: { ...index.input, offset: -1 } }, { ...index, input: { ...index.input, limit: 0 } },
		{ ...write, input: { file_path: "north.json" } },
	]) assert.throws(() => judge(index, other, north, write), /unmeasurable/);
	assert.throws(() => judge(index, read("../elsewhere/north.json"), write), /unmeasurable/);
	assert.throws(() => judge(index, { ...north, input: { ...north.input, offset: 2 } }, write), /unmeasurable/);
});

test("all attempts including the distinct controls are budgeted before the first call", () => {
	const good = config();
	assert.deepEqual(configuration(good, sample), good);
	const base = good.variants[0];
	for (const change of [
		{ timeoutSeconds: 0 }, { timeoutSeconds: 901 }, { maxTrialCents: 0 }, { maxTrialCents: 2501 }, { trials: 0 }, { trials: 11 },
		{ trials: 1.5 }, { budgetCents: null }, { trials: 2, budgetCents: 199 }, { budgetCents: 100001 }, { extra: 1 },
		{ variants: [] }, { variants: [base] }, { variants: [{ ...base, rules: "2".repeat(40) }, good.variants[1]] },
		{ variants: Array(5).fill(base) }, { baseline: "main" },
	]) assert.throws(() => configuration({ ...good, ...change }, sample), /config/);
	for (const change of [
		{ ...base, id: "same" }, { id: "base" }, { prompt: "user message" }, { effort: "!" }, { rules: "2".repeat(40) },
		{ id: "--arg" }, { model: "--shell" }, { model: "claude-test\nignore" }, { extra: 1 }, { rules: "HEAD" },
	]) assert.throws(() => configuration({ ...good, variants: [base, { ...good.variants[1], ...change }] }, sample), /config/);
	const variants = ["low", "medium", "high", "max"].map(effort => ({ ...base, id: effort, effort }));
	const max = { ...good, budgetCents: 2000, trials: 10, variants };
	assert.deepEqual(configuration(max, sample), max);
	assert.equal(schedule(max).length, 80);
});

const resultEvent = {
	type: "result", subtype: "success", total_cost_usd: 0.03125,
	modelUsage: { "claude-sonnet-5-5": { inputTokens: 2, cacheCreationInputTokens: 3 } },
};
const response = (events, status = 0) => ({ status, stdout: events.map(event => JSON.stringify(event)).join("\n") });
const assistant = { type: "assistant", message: { model: "claude-sonnet-5-5", content: [] } };

test("every observed model must account for its own usage before a trial can support a suggestion", () => {
	const extra = { "claude-haiku-4-5": { inputTokens: 10, cacheCreationInputTokens: 1 } };
	const nested = { ...assistant, parent_tool_use_id: "agent", message: { ...assistant.message, model: "claude-haiku-4-5" } };
	const good = resultEvent.modelUsage;
	const run = (events, modelUsage) => measure(response([...events, { ...resultEvent, modelUsage }]), () => true, 200);
	for (const [events, usage] of [
		[[assistant], extra], [[assistant], { ...good, ...extra }], [[assistant, nested], good],
		[[assistant], Object.values(good)], [[], good],
	]) {
		const row = run(events, usage);
		assert.equal(row.fresh, null);
		assert.equal(row.costMicros, 31250);
		const report = paired();
		report.variants[1].pairs[0].task = row;
		assert.equal(compare(report).reason, "incomplete");
	}
	assert.equal(run([assistant, assistant], good).fresh, 5);
	const mixed = run([assistant, nested], { ...good, ...extra });
	assert.equal(mixed.fresh, 16);
	assert.equal(mixed.effective, null);
});

test("a tool trial distinguishes an empty answer from a missing, duplicated or unmatched result", t => {
	const repo = scratch(t);
	const { task } = scenarios("tool");
	for (const [file, text] of Object.entries(task.files)) writeFileSync(join(repo, file), text);
	writeFileSync(join(repo, "result.json"), JSON.stringify(solutions.tool));
	const call = { ...assistant, message: { ...assistant.message, content: [
		{ type: "tool_use", id: "read", name: "Read", input: { file_path: "data.json" } },
	] } };
	const answer = (id, error = false) => ({ type: "user", message: { content: [
		{ type: "tool_result", tool_use_id: id, content: "", is_error: error },
	] } });
	const run = (...events) => measure(response([...events, resultEvent]), summary => task.judge({ ...summary, repo }), 7);
	const done = answer("read");
	assert.equal(run(call, done).status, "passed");
	assert.equal(run(call, answer("read", true)).status, "failed");
	for (const events of [[call], [call, answer("other")], [call, done, done], [call, done, call], [done, call, done]]) {
		const row = run(...events);
		assert.equal(row.status, "not_finished");
		assert.equal(row.costMicros, 31250);
	}
});

test("setup, execution, judge, missing provenance and ordinary failures remain distinct", () => {
	const good = response([assistant, resultEvent]);
	const pass = () => true;
	assert.deepEqual(measure(good, pass, 500), {
		status: "passed", elapsedMs: 500, effective: "claude-sonnet-5-5", costMicros: 31250, fresh: 5,
	});
	assert.equal(measure(good, () => false, 1).status, "failed");
	assert.equal(measure(good, () => { throw Error("judge"); }, 1).status, "judge_failed");
	assert.equal(measure(response([], 1), pass, 1).status, "setup_failed");
	assert.equal(measure(response([assistant]), pass, 1).status, "not_finished");
	assert.equal(measure(response([assistant, resultEvent], null), pass, 1).status, "not_finished");
	assert.equal(measure({ ...good, stdout: good.stdout + "\nmalformed" }, pass, 1).status, "not_finished");
	assert.equal(measure(response([resultEvent]), pass, 1).effective, null);
	assert.equal(measure(response([assistant, { ...resultEvent, modelUsage: {} }]), pass, 1).fresh, null);
	assert.equal(measure(response([assistant, { ...resultEvent, total_cost_usd: null }]), pass, 1).costMicros, null);
});

function experimentRepo(t) {
	const home = scratch(t);
	const root = join(home, "etabli");
	mkdirSync(root);
	const git = (...args) => execFileSync("git", ["-C", root, "-c", "user.email=t@example.test", "-c", "user.name=Test", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
	const commit = () => {
		git("add", ".");
		git("commit", "--quiet", "-m", "fixture");
		return git("rev-parse", "HEAD");
	};
	for (const path of ["agent-evals/run.mjs", "agent-evals/factory.mjs", "agent-evals/factory", "scripts/lib/factory-metrics.mjs", "claude", "workflow", "skills/shared"]) {
		cpSync(join(ROOT, path), join(root, path), { recursive: true });
	}
	git("init", "--quiet");
	const baseline = commit();
	writeFileSync(join(root, "workflow/agent-rules.md"), "Use evidence\n");
	const candidate = commit();
	const settings = join(home, "config.json");
	const executable = join(home, "--stub");
	writeFileSync(executable, `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
const has = (key, value) => args.indexOf(key) >= 0 && args[args.indexOf(key)+1] === value;
const home = process.env.HOME;
const proof = args.includes("--append-system-prompt");
if (fs.existsSync(${JSON.stringify(root)}) || fs.existsSync("result.json") || fs.existsSync(home + "/work/etabli/agent-evals")) process.exit(3);
if (!has("--model", "claude-sonnet-5-5") || !has("--max-budget-usd", "0.25") || !has("--effort", "medium")) process.exit(4);
const task = fs.readFileSync(0, "utf8");
const rules = fs.readFileSync(home + "/.claude/workflow/agent-rules.md", "utf8");
if (proof !== rules.startsWith("Use evidence")) process.exit(5);
if (task.includes("index.json")) {
	if (!has("--tools", "Read,Write")) process.exit(6);
	const files = ["index.json", "north.json", proof ? "south.json" : "index.json"];
	for (const [i, file] of files.entries()) {
		const id = "tool" + i;
		const input = { file_path: process.cwd() + "/" + file };
		console.log(JSON.stringify({ type: "assistant", message: { model: "claude-sonnet-5-5", content: [{ type: "tool_use", id, name: "Read", input }] } }));
		console.log(JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: fs.readFileSync(file, "utf8") }] } }));
	}
	fs.writeFileSync("result.json", '"oslo"');
} else fs.writeFileSync("result.json", task.includes("labels.json") ? '["iris","elm"]' : proof ? '[[3,3],[null,8],[0,0]]' : '[[3,3],[null,8]]');
console.log(JSON.stringify(${JSON.stringify(assistant)}));
console.log(JSON.stringify(${JSON.stringify(resultEvent)}));
`, { mode: 0o700 });
	const options = config(baseline);
	options.variants[1].rules = candidate;
	const run = (input = { ...sample, target: "etabli" }, args = []) => {
		writeFileSync(settings, JSON.stringify(options));
		return cli(input, ["--config", settings, "--claude", executable, ...args], root);
	};
	return { run, options, commit, root, executable };
}

const sandbox = process.platform === "linux" && spawnSync("bwrap", ["--ro-bind", "/", "/", "--unshare-net", "/usr/bin/true"]).status === 0;
test("pin the evaluator, isolate each pair and deliver the exact limits through bubblewrap", { skip: !sandbox }, t => {
	const { run, options, commit, root } = experimentRepo(t);
	const { status, stderr, stdout } = run();
	assert.equal(status, 0, stderr);
	const report = JSON.parse(stdout).change.report;
	assert.equal(report.runner, "offline");
	assert.equal(report.summary.reason, "offline");
	assert.equal(report.summary.suggestion, null);
	const [base, proof] = report.variants;
	assert.equal(base.pairs[0].task.status, "failed", stdout);
	assert.equal(base.pairs[0].control.status, "passed");
	assert.equal(proof.pairs[0].task.status, "passed");
	assert.equal(proof.pairs[0].control.status, "passed");
	assert.equal(stdout.includes("result.json"), false);
	const context = run({ ...sample, target: "etabli", metric: "context" });
	assert.equal(context.status, 0, context.stderr);
	const arms = JSON.parse(context.stdout).change.report.variants;
	assert.deepEqual(arms.map(arm => arm.pairs[0].task.status), ["failed", "passed"]);
	assert.equal(run(sample).status, 1);
	assert.equal(run(undefined, ["--claude", "other"]).status, 2);
	const judge = join(root, "agent-evals/factory/scenarios.mjs");
	const source = readFileSync(judge, "utf8");
	writeFileSync(judge, source + "\n");
	assert.equal(run().status, 1);
	options.variants[1].rules = commit();
	writeFileSync(judge, source);
	assert.equal(run().status, 1);
});

test("a timeout or overspend stops further calls without pretending a retry passed", { skip: !sandbox }, t => {
	const { run, options, executable } = experimentRepo(t);
	const stub = readFileSync(executable, "utf8");
	writeFileSync(executable, stub.replace("0.03125", "0.30"));
	const over = run();
	assert.equal(over.status, 0, over.stderr);
	const rows = JSON.parse(over.stdout).change.report.variants;
	assert.equal(rows[0].pairs[0].task.costMicros, 300000);
	assert.equal(rows[0].pairs[0].control.status, "not_finished");
	assert.equal(rows[1].pairs[0].task.elapsedMs, 0);
	writeFileSync(executable, "#!/bin/sh\nexec sleep 30\n");
	options.timeoutSeconds = 1;
	const timed = run();
	assert.equal(timed.status, 0, timed.stderr);
	const first = JSON.parse(timed.stdout).change.report.variants[0].pairs[0];
	assert.equal(first.task.status, "not_finished");
	assert.ok(first.task.elapsedMs >= 900);
	assert.equal(first.control.elapsedMs, 0);
});

test("a client that hangs after printing a bill stops all later attempts and keeps that bill", { skip: !sandbox }, t => {
	const { run, options, executable } = experimentRepo(t);
	writeFileSync(executable, `#!/bin/sh
printf '%s\\n' '${JSON.stringify(assistant)}' '${JSON.stringify(resultEvent)}'
exec sleep 30
`);
	options.timeoutSeconds = 1;
	const timed = run();
	assert.equal(timed.status, 0, timed.stderr);
	const [base, candidate] = JSON.parse(timed.stdout).change.report.variants;
	const { task, control } = base.pairs[0];
	assert.equal(task.status, "not_finished");
	assert.equal(task.costMicros, 31250);
	assert.ok(task.elapsedMs >= 900);
	for (const skipped of [control, candidate.pairs[0].task, candidate.pairs[0].control]) {
		assert.equal(skipped.elapsedMs, 0);
		assert.equal(skipped.costMicros, null);
		assert.equal(skipped.status, "not_finished");
	}
});

function paired() {
	const plan = config();
	const pass = { status: "passed", elapsedMs: 200, costMicros: 31250, effective: plan.variants[0].model, fresh: 5 };
	const fail = { ...pass, status: "failed" };
	const variants = plan.variants.map((variant, index) => ({
		...variant,
		pairs: [0, 1, 2].map(trial => ({ trial, task: { ...(index || trial === 2 ? pass : fail) }, control: { ...pass } })),
	}));
	return { ...plan, schema_version: 2, trials: 3, budgetCents: 300, variants, suite: suiteDigest(), runner: "claude", binding: sample.binding, metric: sample.metric };
}

test("reordering trial pairs cannot hide a regression", () => {
	const report = paired();
	const candidate = report.variants[1];
	candidate.pairs[2].task.status = "failed";
	const ordered = compare(report);
	assert.equal(ordered.status, "regressed");
	candidate.pairs.reverse();
	assert.deepEqual(compare(report), ordered);
	for (const trial of [undefined, 1, 3]) {
		candidate.pairs[0].trial = trial;
		assert.throws(() => compare(report), /trial identities/);
	}
});

test("a suggestion needs repeated paired wins with no loss, no guardrail failure and complete evidence", () => {
	const positive = paired();
	const { status, suggestion, scores } = compare(positive);
	assert.equal(status, "promising");
	assert.equal(suggestion, "proof");
	assert.deepEqual(scores.map(({ passed, wins, losses, controls }) => [passed, wins, losses, controls]), [[1, 0, 0, 3], [3, 2, 0, 3]]);
	assert.equal(scores[1].costMicros, 187500);
	assert.equal(scores[1].elapsedMs, 1200);
	assert.equal(scores[1].fresh, 30);
	const expected = JSON.parse(readFileSync(join(ROOT, "tests/fixtures/factory/report.json")));
	assert.deepEqual(expected, ownerRecord(sample, positive));
	for (const [why, edit] of [
		["offline", data => data.runner = "offline"],
		["small_sample", data => { data.trials = 1; data.variants.forEach(v => v.pairs.splice(1)); }],
		["no_failure", (_, base) => base.pairs.forEach(pair => pair.task.status = "passed")],
		["control", (_, base) => base.pairs[1].control.status = "failed"],
		["control", (_, base, trial) => trial.pairs[2].control.status = "failed"],
		["incomplete", (_, base, trial) => trial.pairs[0].task.status = "judge_failed"],
		["incomplete", (_, base, trial) => trial.pairs[0].task.fresh = null],
		["incomplete", (_, base, trial) => trial.pairs[1].task.costMicros = null],
		["incomplete", (_, base) => base.pairs[0].control.status = "setup_failed"],
		["incomplete", (_, base) => base.pairs[0].task.effective = "claude-other"],
		["incomplete", (_, base) => base.pairs[0].task.effective = null],
		["budget", (_, base) => base.pairs[1].task.costMicros = 250001],
		["loss", (_, base, trial) => trial.pairs[2].task.status = "failed"],
		["insufficient_wins", (_, base, trial) => trial.pairs[0].task.status = "failed"],
		["insufficient_wins", data => data.metric = "cost"],
	]) {
		const data = paired();
		edit(data, ...data.variants);
		const summary = compare(data);
		assert.equal(summary.reason, why);
		assert.equal(summary.suggestion, null);
		assert.notEqual(summary.status, "promising");
	}
});

test("tie breaking gives priority to recovered failures then lower spend, with no route changes", () => {
	const data = paired();
	const third = structuredClone(data.variants[1]);
	third.id = "minimal";
	third.prompt = "minimal";
	data.variants.push(third);
	data.budgetCents = 450;
	assert.equal(compare(data).suggestion, "proof");
	third.pairs[1].task.costMicros--;
	assert.equal(compare(data).suggestion, "minimal");
	third.pairs[0].task.status = "failed";
	assert.equal(compare(data).suggestion, "proof");
	third.pairs[0].task.status = "passed";
	data.metric = "cost";
	third.pairs[0].task.fresh--;
	assert.equal(compare(data).suggestion, "minimal");
});
