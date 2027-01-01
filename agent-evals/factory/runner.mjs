import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isolation, settingsFor, summarize } from "../run.mjs";
import { between, exact, model, prompts } from "./input.mjs";
import { scenarios } from "./scenarios.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const HOME = homedir();
const WORK = join(HOME, "work");
const CLAUDE = join(HOME, ".claude");
const SUITE = [
	"agent-evals/factory.mjs", "agent-evals/run.mjs", "agent-evals/factory/input.mjs",
	"agent-evals/factory/scenarios.mjs", "agent-evals/factory/report.mjs", "agent-evals/factory/runner.mjs", "scripts/lib/factory-metrics.mjs",
];

function git(...args) {
	return execFileSync("git", ["-C", ROOT, ...args], { stdio: ["ignore", "pipe", "pipe"], timeout: 30000, maxBuffer: 8 << 20 });
}

export function suiteDigest(baseline) {
	const hash = createHash("sha256");
	for (const file of SUITE) {
		const bytes = readFileSync(join(ROOT, file));
		if (baseline && !git("show", baseline + ":" + file).equals(bytes)) throw new Error("use the evaluator from the baseline commit");
		hash.update(file).update("\0").update(bytes).update("\0");
	}
	return hash.digest("hex");
}

export function checkSuite(data, baseline) {
	const suite = suiteDigest(baseline);
	if (suite !== data.suite) throw new Error("incompatible factory suite, use the matching Etabli checkout and export a fresh case");
	return suite;
}

// Only an explicit rule or skill edit may vary between commits. In particular
// the candidate cannot bring its own executable hooks, fixtures or judge.
function snapshot(dir, baseline, ref) {
	if (git("cat-file", "-t", ref).toString().trim() !== "commit") throw new Error("expected a full commit");
	if (ref !== baseline) {
		const changed = git("diff", "--no-renames", "--name-only", "-z", baseline, ref).toString().split("\0").filter(Boolean);
		const allowed = /^(claude\/claude-global|skills\/shared\/.+|workflow\/.+)\.md$/;
		if (!changed.length || !changed.every(name => allowed.test(name))) throw new Error("candidate must change only rules or skills");
	}
	const paths = ["claude", "workflow", "skills/shared"];
	const files = git("ls-tree", "-r", "-z", ref, "--", ...paths).toString().split("\0").filter(Boolean);
	if (files.some(row => !/^100(644|755) blob /.test(row))) throw new Error("expected plain rule files");
	const rules = join(dir, ref);
	mkdirSync(rules);
	execFileSync("tar", ["-xf", "-", "-C", rules], { input: git("archive", "--format=tar", ref, "--", ...paths), timeout: 30000 });
	const settings = join(dir, ref + ".json");
	writeFileSync(settings, JSON.stringify(settingsFor(rules, {})));
	return { rules, settings };
}

export function schedule({ trials, variants }) {
	const jobs = [];
	// Rotate first arm and task to avoid always giving one variant a warm cache.
	for (let trial = 0; trial < trials; trial++) {
		for (let n = 0; n < variants.length; n++) {
			const index = (n + trial) % variants.length;
			for (const kind of (trial % 2 ? ["control", "task"] : ["task", "control"])) jobs.push({ index, trial, kind });
		}
	}
	return jobs;
}

function empty(status, elapsedMs = 0) {
	return { status, elapsedMs, effective: null, costMicros: null, fresh: null };
}

export function measure(child, judge, elapsedMs) {
	const raw = child.stdout?.trim();
	if (!raw) return empty(child.error?.code === "ETIMEDOUT" ? "not_finished" : "setup_failed", elapsedMs);
	let events, summary;
	try {
		events = raw.split("\n").filter(Boolean).map(line => JSON.parse(line));
		summary = summarize(events);
	} catch {
		return empty("not_finished", elapsedMs);
	}
	const replies = events.filter(event => event.type === "result");
	if (replies.length !== 1) return empty("not_finished", elapsedMs);
	const [result] = replies;
	const assistants = events.filter(event => event.type === "assistant");
	const executed = [...new Set(assistants.map(event => event.message?.model))];
	const primary = assistants.find(event => !event.parent_tool_use_id)?.message?.model;
	// A total is attributable only when every observed model, including
	// those of subagents, has a counter and no other model contributed.
	const complete = executed.length > 0 && executed.every(model) && exact(result.modelUsage, executed) &&
		Object.values(result.modelUsage).every(m => between(m?.inputTokens, 0, 1e9) && between(m?.cacheCreationInputTokens, 0, 1e9));
	const usd = result.total_cost_usd;
	const row = {
		status: "not_finished", elapsedMs,
		effective: executed.length === 1 && model(primary) ? primary : null,
		costMicros: Number.isFinite(usd) && usd >= 0 && usd <= 10000 ? Math.round(usd * 1e6) : null,
		fresh: complete && between(summary.fresh, 0, 1e9) ? summary.fresh : null,
	};
	if (child.status === 0 && !child.error && summary.finished && summary.toolsComplete) {
		try {
			row.status = judge(summary) ? "passed" : "failed";
		} catch {
			row.status = "judge_failed";
		}
	}
	return row;
}

function attempt(dir, spec, variant, source, config, stub) {
	const home = mkdtempSync(join(dir, "trial-"));
	try {
		const repo = join(home, "work/app");
		const profile = join(home, ".claude");
		mkdirSync(repo, { recursive: true });
		mkdirSync(profile);
		for (const [file, text] of Object.entries(spec.files)) writeFileSync(join(repo, file), text);
		for (const [name, path] of Object.entries({
			"CLAUDE.md": "claude/claude-global.md", workflow: "workflow", skills: "skills/shared", hooks: "claude/hooks",
		})) symlinkSync(join(WORK, "etabli", path), join(profile, name));
		const args = isolation([], "--bind", home, HOME, "--ro-bind", source.rules, join(WORK, "etabli"),
			"--ro-bind", source.settings, join(CLAUDE, "settings.json"));
		if (!ROOT.startsWith(HOME + "/") && !ROOT.startsWith("/tmp/")) args.push("--tmpfs", ROOT);
		const rtk = join(HOME, ".local/bin/rtk");
		if (existsSync(rtk)) args.push("--ro-bind", realpathSync(rtk), rtk);
		const command = stub ? "/tmp/factory-client" : "claude";
		if (stub) {
			args.push("--unshare-net", "--ro-bind", stub, command);
		} else {
			const login = join(CLAUDE, ".credentials.json");
			args.push("--ro-bind-try", login, login);
		}
		const cwd = join(WORK, "app");
		args.push("--new-session", "--chdir", cwd, command, "-p", "--model", variant.model, "--effort", variant.effort,
			"--max-budget-usd", (config.maxTrialCents / 100).toFixed(2), "--setting-sources", "user", "--strict-mcp-config",
			"--no-session-persistence", "--permission-mode", "bypassPermissions", "--tools", spec.tools ?? "Read,Write,Edit,Glob,Grep,Bash,Skill,AskUserQuestion",
			"--output-format", "stream-json", "--verbose");
		if (prompts[variant.prompt]) args.push("--append-system-prompt", prompts[variant.prompt]);
		const started = performance.now();
		const child = spawnSync("bwrap", args, {
			env: { HOME, LANG: "C.UTF-8", PATH: join(HOME, ".local/bin") + ":/usr/local/bin:/usr/bin:/bin", GIT_CONFIG_GLOBAL: "/dev/null" },
			input: spec.prompt, encoding: "utf8", timeout: config.timeoutSeconds * 1000, killSignal: "SIGKILL", maxBuffer: 4 << 20,
		});
		const row = measure(child, summary => spec.judge({ ...summary, repo, cwd }), Math.ceil(performance.now() - started));
		return { row, timedOut: child.error?.code === "ETIMEDOUT" };
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
}

export function execute(data, config, client) {
	const suite = checkSuite(data, config.baseline);
	const stub = client && realpathSync(client);
	const dir = mkdtempSync(join(tmpdir(), "factory-replay-"));
	try {
		const cases = scenarios(data.metric);
		const sources = new Map();
		const variants = config.variants.map(variant => {
			const { rules } = variant;
			if (!sources.has(rules)) sources.set(rules, snapshot(dir, config.baseline, rules));
			return { ...variant, pairs: Array.from({ length: config.trials }, (_, trial) => ({ trial })) };
		});
		let stopped = false;
		for (const { index, trial, kind } of schedule(config)) {
			const variant = variants[index];
			if (stopped) {
				variant.pairs[trial][kind] = empty("not_finished");
				continue;
			}
			const { row, timedOut } = attempt(dir, cases[kind], variant, sources.get(variant.rules), config, stub);
			variant.pairs[trial][kind] = row;
			stopped = timedOut || row.costMicros === null || row.costMicros > config.maxTrialCents * 10000 || row.status === "setup_failed";
		}
		return { ...config, schema_version: 2, suite, runner: stub ? "offline" : "claude", binding: data.binding, metric: data.metric, variants };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}
