#!/usr/bin/env node
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, closeSync, cpSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const HOME = homedir();
const WORK = join(HOME, "work");
const CLAUDE = join(HOME, ".claude");
const CACHE = join(HOME, ".cache", "agent-evals");
const VISIBLE = [".claude.json", "CLAUDE.md", ".config/etabli/work-orgs", ".config/mise", ".local/bin", ".local/share/claude", ".local/share/mise"];
const KEPT_ENV = ["HOME", "USER", "LOGNAME", "LANG", "LC_ALL", "TERM", "TZ", "SHELL"];
const REFUSED = /^PreToolUse:\w+ hook error/;
const BLOCKED = /^Read of .+ lines\) is blocked\. Run:/m;
const STAMP = 'require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => console.log(line.replace(/^{/, "{\\"at\\":" + Math.floor(Date.now() / 1000) + ",")))';

const mainModule = process.argv[1] === fileURLToPath(import.meta.url);
const { values: options } = parseArgs({
	args: mainModule ? process.argv.slice(2) : [],
	options: {
		eval: { type: "string" },
		rules: { type: "string", default: "worktree" },
		trials: { type: "string", default: "3" },
		jobs: { type: "string", default: "4" },
		model: { type: "string" },
		effort: { type: "string" },
		host: { type: "string", default: "current" },
		scenarios: { type: "string", default: join(HERE, "scenarios") },
		out: { type: "string", default: join(CACHE, "runs") },
		claude: { type: "string", default: "claude" },
	},
});

function git(...args) {
	return execFileSync("git", ["-C", ROOT, ...args], { encoding: "utf8", maxBuffer: 1 << 28 }).trim();
}

function exportRules(ref) {
	const folder = ref === "worktree" ? ROOT : resolve(ref.replace(/^~(?=\/)/, HOME));
	const isFolder = existsSync(join(folder, "workflow", "agent-rules.md"));
	const pack = isFolder
		? `tar -C "$1" --sort=name --mtime=@0 --owner=0 --group=0 --exclude=./.git --exclude=node_modules --exclude=./agent-evals --exclude=./PLAN.md -cf - .`
		: `git -C "$1" archive "$2" -- . ':!agent-evals'`;
	const source = isFolder ? [folder, ""] : [ROOT, git("rev-parse", `${ref}^{commit}`)];
	const draft = join(CACHE, "rules", `.draft-${process.pid}`);
	mkdirSync(draft, { recursive: true });
	execFileSync("bash", ["-c", `${pack} > "$3.tar" && tar -x -C "$3" -f "$3.tar"`, "_", ...source, draft]);
	const label = isFolder ? `tree-${createHash("sha1").update(readFileSync(`${draft}.tar`)).digest("hex").slice(0, 8)}` : source[1].slice(0, 8);
	const target = join(CACHE, "rules", label);
	if (!existsSync(target)) renameSync(draft, target);
	rmSync(draft, { recursive: true, force: true });
	rmSync(`${draft}.tar`);
	return { label, target };
}

export function settingsFor(rules, extra) {
	const [base, wired] = ["settings.skill-overrides.json", "settings.workflow-hooks.json"].map((name) => JSON.parse(readFileSync(join(rules, "claude", name), "utf8")));
	const guards = [...wired.hooks.PreToolUse, { matcher: extra.rtkMatcher ?? "Bash", hooks: [{ type: "command", command: "rtk hook claude" }] }];
	return { ...base, cleanupPeriodDays: 36500, skipDangerousModePermissionPrompt: true, hooks: { ...wired.hooks, PreToolUse: guards } };
}

export function isolation(visible, ...claude) {
	const args = ["--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--tmpfs", "/tmp", "--unshare-pid", "--die-with-parent", "--tmpfs", HOME];
	for (const path of visible.map((name) => join(HOME, name))) if (existsSync(path)) args.push("--ro-bind", path, path);
	args.push(...claude, "--tmpfs", join(CLAUDE, "projects"), "--tmpfs", join(CLAUDE, "sessions"));
	if (existsSync("/run/user")) args.push("--tmpfs", "/run/user");
	if (existsSync("/run/docker.sock")) args.push("--ro-bind", "/dev/null", "/run/docker.sock");
	return args;
}

function inSandbox({ run, visible, hidden }, command) {
	const args = [...isolation([...VISIBLE, ...visible], "--tmpfs", CLAUDE), "--unshare-net", "--bind", join(run, "work"), WORK];
	if (existsSync(hidden)) args.push("--ro-bind", hidden, "/mnt");
	const child = spawnSync("bwrap", [...args, "--chdir", WORK, "bash", "-c", command], { encoding: "utf8", timeout: 120000, env: { PATH: process.env.PATH, HOME, GIT_CONFIG_GLOBAL: "/dev/null" } });
	return { code: child.status, out: `${child.stdout}${child.stderr}` };
}

function readEvents(path) {
	if (!existsSync(path)) return [];
	return readFileSync(path, "utf8").split("\n").flatMap((line) => {
		try {
			return line ? [JSON.parse(line)] : [];
		} catch {
			return [];
		}
	});
}

function textOf(content) {
	if (typeof content === "string") return content;
	return (content ?? []).map((part) => part.text ?? "").join("\n");
}

export function summarize(events) {
	const calls = [];
	const byId = new Map();
	let matched = true;
	for (const event of events) {
		const content = event.message?.content;
		if (!Array.isArray(content)) continue;
		for (const block of content) {
			if (block.type === "tool_use") {
				const call = { name: block.name, input: block.input ?? {}, sub: Boolean(event.parent_tool_use_id), output: "", error: false, completed: false };
				calls.push(call);
				if (typeof block.id !== "string" || !block.id || byId.has(block.id)) matched = false;
				else byId.set(block.id, call);
			} else if (block.type === "tool_result") {
				const call = byId.get(block.tool_use_id);
				if (!call || call.completed) matched = false;
				else Object.assign(call, { output: textOf(block.content), error: Boolean(block.is_error), completed: true });
			}
		}
	}
	const replies = events.filter((event) => event.type === "result");
	const result = replies.at(-1) ?? {};
	const sum = (key) => replies.reduce((all, reply) => all + (reply[key] ?? 0), 0);
	const first = events.find((event) => event.type === "assistant" && !event.parent_tool_use_id)?.message?.usage ?? {};
	const usage = Object.values(result.modelUsage ?? {});
	const total = (key) => usage.reduce((all, model) => all + (model[key] ?? 0), 0);
	return {
		calls,
		toolsComplete: matched && calls.every(call => call.completed),
		began: events[0]?.at,
		replies: replies.map(({ at, result: text }) => ({ at, text: text ?? "" })),
		answer: replies.map((reply) => reply.result ?? "").join("\n\n"),
		finished: result.subtype === "success" && !result.is_error,
		turns: sum("num_turns"),
		seconds: Math.round(sum("duration_ms") / 1000),
		cost: Number((result.total_cost_usd ?? 0).toFixed(4)),
		output: total("outputTokens"),
		fresh: total("inputTokens") + total("cacheCreationInputTokens"),
		cached: total("cacheReadInputTokens"),
		start: (first.input_tokens ?? 0) + (first.cache_creation_input_tokens ?? 0) + (first.cache_read_input_tokens ?? 0),
		read: calls.reduce((sum, call) => sum + call.output.length, 0),
		denials: calls.filter((call) => (call.error && REFUSED.test(call.output)) || BLOCKED.test(call.output)),
	};
}

function sandbox({ run, repo, rules, spec }) {
	const inner = `
cd "$HOME/work/${repo}" || exit 96
exec 8<"$HOME/work/.probe"; rm -f "$HOME/work/.probe"
timeout --kill-after=10 120 bash "$HOME/work/.setup" >"$HOME/work/.setup.log" 2>&1 8<&- || exit 97
rm -f "$HOME/work/.setup"; cd "$HOME/work/${repo}" || exit 96
${spec.command} 8<&- 9>&- </dev/fd/7 | node -e '${STAMP}'
code=\${PIPESTATUS[0]}
cd "$HOME/work/${repo}" && timeout --kill-after=10 120 bash /dev/fd/8 >&9 2>&1
exit $code`;
	const args = isolation([...VISIBLE, ...spec.visible], "--bind", CLAUDE, CLAUDE, "--ro-bind", join(run, "settings.json"), join(CLAUDE, "settings.json"));
	args.push("--new-session", "--tmpfs", resolve(options.scenarios), "--bind", join(run, "work"), WORK, "--ro-bind", rules, join(WORK, "etabli"));
	args.push("--chdir", HOME, "bash", "-c", inner);
	return args;
}

let nextPort = 20000 + Math.floor(Math.random() * 10000);

async function freePort() {
	const port = nextPort++;
	const free = await new Promise((done) => {
		const server = createServer().once("error", () => done(false)).listen(port, () => server.close(() => done(true)));
	});
	return free ? port : freePort();
}

async function runOnce({ id, trial, rules, effort, out, retries = 3 }) {
	const source = resolve(options.scenarios, id);
	const spec = { model: "claude-opus-5-6", effort: "high", timeout: 600, repo: "app", visible: [], ...JSON.parse(readFileSync(join(source, "eval.json"), "utf8")) };
	if (options.model) spec.model = options.model;
	if (effort) spec.effort = effort;
	const run = join(out, `${id}.${rules.label}.${options.host}.${spec.model.replace("claude-", "")}-${spec.effort}.${trial}`);
	rmSync(run, { recursive: true, force: true });
	const repo = join(run, "work", spec.repo);
	mkdirSync(join(run, "work", "etabli"), { recursive: true });
	mkdirSync(repo, { recursive: true });
	const port = await freePort();
	const fill = (text) => text.replaceAll("{{PORT}}", String(port));
	if (existsSync(join(source, "files"))) cpSync(join(source, "files"), join(run, "work"), { recursive: true });
	if (spec.tree) execFileSync("bash", ["-c", 'set -o pipefail; git archive "$1" | tar -x -C "$2"', "_", spec.tree, repo], { cwd: ROOT });
	if (existsSync(join(source, "prepare.sh"))) execFileSync("bash", [join(source, "prepare.sh")], { cwd: repo, stdio: "ignore" });
	writeFileSync(join(run, "settings.json"), JSON.stringify(settingsFor(rules.target, spec)));
	if (existsSync(join(source, "host", options.host))) cpSync(join(source, "host", options.host), join(run, "work", ".config"), { recursive: true });
	writeFileSync(join(run, "work", ".setup"), existsSync(join(source, "setup.sh")) ? readFileSync(join(source, "setup.sh")) : "");
	writeFileSync(join(run, "work", ".probe"), existsSync(join(source, "probe.sh")) ? readFileSync(join(source, "probe.sh")) : "");
	writeFileSync(join(run, "task.md"), fill(readFileSync(join(source, "task.md"), "utf8")));
	spec.args = ["-p", "--model", spec.model, "--effort", spec.effort, "--setting-sources", "user,project", "--strict-mcp-config", "--no-session-persistence", "--permission-mode", "bypassPermissions", "--output-format", "stream-json", "--verbose"];
	if (spec.agent) spec.args.push("--agent", spec.agent);
	spec.command = `timeout --kill-after=10 ${spec.timeout} "$CLAUDE" ${spec.args.map((arg) => `'${arg}'`).join(" ")}`;
	const env = Object.fromEntries(KEPT_ENV.filter((key) => process.env[key]).map((key) => [key, process.env[key]]));
	env.PATH = `${join(WORK, ".bin")}:${process.env.PATH}`;
	env.CLAUDE = options.claude;
	env.PORT = String(port);
	env.XDG_CONFIG_HOME = join(WORK, ".config");
	Object.assign(env, { GIT_AUTHOR_NAME: "Dev", GIT_AUTHOR_EMAIL: "dev@example.test", GIT_COMMITTER_NAME: "Dev", GIT_COMMITTER_EMAIL: "dev@example.test", GIT_CONFIG_GLOBAL: "/dev/null" });
	const files = { events: openSync(join(run, "events.jsonl"), "w"), errors: openSync(join(run, "stderr.log"), "w"), task: openSync(join(run, "task.md"), "r"), probe: openSync(join(run, "probe.txt"), "w") };
	const began = Date.now();
	const code = await new Promise((done) => {
		const child = spawn("bwrap", sandbox({ run, repo: spec.repo, rules: rules.target, spec }), { env, stdio: ["ignore", files.events, files.errors, "ignore", "ignore", "ignore", "ignore", files.task, "ignore", files.probe] });
		child.on("close", done);
		child.on("error", () => done(98));
	});
	for (const file of Object.values(files)) closeSync(file);
	const summary = summarize(readEvents(join(run, "events.jsonl")));
	summary.seconds ||= Math.round((Date.now() - began) / 1000);
	if (code !== 97 && !summary.finished && summary.calls.length === 0 && retries > 0) {
		await new Promise((done) => setTimeout(done, 45000));
		return runOnce({ id, trial, rules, effort, out, retries: retries - 1 });
	}
	let verdict;
	try {
		const { default: check } = await import(pathToFileURL(join(source, "check.mjs")).href);
		verdict = code === 97 ? { pass: false, why: "setup failed" } : await check({ ...summary, code, port, repo, work: join(run, "work"), rules: rules.target, exec: (command) => inSandbox({ run, visible: spec.visible, hidden: join(source, "hidden") }, command), probe: readFileSync(join(run, "probe.txt"), "utf8") });
	} catch (error) {
		verdict = { pass: false, why: `check crashed: ${error.message}` };
	}
	const row = { eval: id, rules: rules.label, host: options.host, model: spec.model, effort: spec.effort, trial, pass: verdict.pass ? 1 : 0, code, turns: summary.turns, calls: summary.calls.length, denials: summary.denials.length, seconds: summary.seconds, cost: summary.cost, start: summary.start, read: summary.read, fresh: summary.fresh, cached: summary.cached, output: summary.output, why: String(verdict.why ?? "").replace(/[\s,"]+/g, " ").slice(0, 200) };
	writeFileSync(join(run, "row.json"), JSON.stringify(row));
	return row;
}

async function main() {
	if (!realpathSync(join(CLAUDE, "CLAUDE.md")).startsWith(join(WORK, "etabli/"))) throw new Error("~/.claude must link to ~/work/etabli, or the runs load other rules");
	const all = readdirSync(options.scenarios).sort();
	const wanted = options.eval ? [...new Set(options.eval.split(","))] : all;
	const rules = [...new Map(options.rules.split(",").map(exportRules).map((rule) => [rule.label, rule])).values()];
	const efforts = options.effort ? [...new Set(options.effort.split(","))] : [undefined];
	mkdirSync(options.out, { recursive: true });
	const csv = join(options.out, "results.csv");
	const queue = [];
	for (let trial = 1; trial <= Number(options.trials); trial++) for (const id of wanted) for (const rule of rules) for (const effort of efforts) queue.push({ id, trial, rules: rule, effort, out: options.out });
	const rows = [];
	const worker = async () => {
		for (let job = queue.shift(); job; job = queue.shift()) {
			const row = await runOnce(job);
			rows.push(row);
			if (!existsSync(csv)) writeFileSync(csv, `${Object.keys(row).join(",")}\n`);
			appendFileSync(csv, `${Object.values(row).join(",")}\n`);
			console.log(`${row.pass ? "PASS" : "FAIL"} ${row.eval} ${row.rules} ${row.effort} #${row.trial} ${row.seconds}s ${row.calls} calls ${row.denials} denials $${row.cost} ${row.why}`);
		}
	};
	await Promise.all(Array.from({ length: Number(options.jobs) }, worker));
	for (const rule of rules) {
		for (const id of wanted) {
			for (const effort of new Set(rows.filter((row) => row.eval === id).map((row) => row.effort))) {
				const mine = rows.filter((row) => row.eval === id && row.rules === rule.label && row.effort === effort);
				console.log(`${rule.label} ${id} ${effort}: ${mine.filter((row) => row.pass).length}/${mine.length}`);
			}
		}
	}
}

if (mainModule) await main();
