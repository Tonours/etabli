import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

const SCRIPT = join(dirname(import.meta.dirname), "scripts/run-reviewer");
const REPORT = "No findings.\n\nSTATUS: complete";
const THREAD = "01a2a748-43b4-7df2-9970-0851b7ab0658";
const MODELS = { codex: "gpt-6.2-sol", claude: "claude-opus-5-6", pi: "zai/glm-5.4" };

const lines = (...events) => events.map((event) => `${JSON.stringify(event)}\n`).join("");
const say = (text) => ({ type: "item.completed", item: { type: "agent_message", text } });
const reply = (text, model = "glm-5.4", more = {}) => ({ type: "message_end", message: { role: "assistant", provider: "zai", model, stopReason: "stop", content: [{ type: "thinking", thinking: "hm" }, { type: "text", text }], ...more } });
const think = (model, text) => ({ type: "assistant", message: { model, content: [{ type: "thinking", thinking: "hm" }, { type: "text", text }] } });
const output = {
	codex: (text) => lines({ type: "thread.started", thread_id: THREAD }, say("I read the patch."), say(text), { type: "item.completed", item: { type: "todo_list", text: "done" } }, { type: "turn.completed" }),
	claude: (text, model = MODELS.claude) => lines({ type: "system" }, think(model, "I read the patch."), { type: "user" }, think(model, text), { type: "result", subtype: "success", is_error: false, result: text }),
	pi: (text, model) => lines({ type: "session" }, { type: "message_end", message: { role: "user" } }, reply(text, model), { type: "agent_end" }),
};

/** A program named like the runner comes first on PATH: it records its call, prints `stdout`, then runs `script`. */
function setup(t, runner, { stdout = output[runner](REPORT), script = "exit 0", codexModel = MODELS.codex, codexRecords, codexHome } = {}) {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "run-reviewer-test-")));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	for (const name of ["bin", "tmp", "repo", ".codex/sessions/2026/12/24"]) mkdirSync(join(dir, name), { recursive: true });
	writeFileSync(join(dir, ".codex/sessions/2026/12/24", `rollout-2026-12-24T10-00-00-${THREAD}.jsonl`), lines(...(codexRecords ?? [{ type: "turn_context", payload: { model: MODELS.codex } }, { type: "token_usage_record", payload: { model: codexModel } }])));
	writeFileSync(join(dir, "prompt.md"), "Review.\nLast line: STATUS: complete\n");
	writeFileSync(join(dir, "change.diff"), "+added line\n");
	writeFileSync(join(dir, "stdout"), stdout);
	writeFileSync(join(dir, "bin", runner), `#!/bin/sh\nprintf '%s\\n' "$@" > '${dir}/argv'\npwd > '${dir}/cwd'\ncat > '${dir}/stdin'\nprintf '%s' "$ENABLE_CLAUDEAI_MCP_SERVERS" > '${dir}/connectors'\ncat '${dir}/stdout'\n${script}\n`, { mode: 0o755 });
	const env = { ...process.env, HOME: dir, CODEX_HOME: codexHome && join(dir, codexHome), TMPDIR: join(dir, "tmp"), PATH: `${dir}/bin:${process.env.PATH}` };
	if (!codexHome) delete env.CODEX_HOME;
	return {
		dir,
		read: (name) => readFileSync(join(dir, name), "utf8"),
		spawn: (...args) => spawn(process.execPath, [SCRIPT, ...args], { cwd: join(dir, "repo"), env, stdio: ["ignore", "pipe", "pipe"] }),
		env,
		run: (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd: join(dir, "repo"), env, encoding: "utf8", input: "text for nobody", maxBuffer: 10_000_000, timeout: 20_000, killSignal: "SIGKILL" }),
		args: (...more) => ["--runner", runner, "--model", MODELS[runner], "--prompt-file", `${dir}/prompt.md`, ...more],
	};
}
/** The process that wrote `repo/pid` ends, within the time a loaded machine needs. */
async function ends(place) {
	const pid = Number(place.read("repo/pid"));
	const until = performance.now() + 5000;
	try {
		while (process.kill(pid, 0) && performance.now() < until) await sleep(20);
		return false;
	} catch {
		return true;
	}
}

const ARGV = {
	codex: () => ["exec", "--sandbox", "read-only", "--skip-git-repo-check", "--ignore-user-config", "--ignore-rules", "--color", "never", "--json", "--model", "gpt-6.2-sol", "-c", "model_reasoning_effort=high", "-"],
	claude: () => [
		...["-p", "--no-session-persistence", "--permission-mode", "dontAsk", "--permission-prompts", "none", "--tools", "Read,Grep,Glob", "--disable-slash-commands", "--strict-mcp-config", "--no-chrome"],
		...["--setting-sources", "", "--settings", '{"disableAllHooks":true}', "--output-format", "stream-json", "--verbose", "--model", "claude-opus-5-6", "--effort", "high"],
	],
	pi: () => [
		...["--mode", "json", "-p", "--no-session", "--no-skills", "--no-extensions", "--no-mcp", "--no-context-files", "--tools", "read,grep", "--model", "zai/glm-5.4", "--thinking", "high"],
		...["--append-system-prompt", "prompt.md", "@change.diff"],
	],
};

for (const runner of ["codex", "claude", "pi"]) {
	test(`${runner} reviews the patch in the caller's directory, read only`, (t) => {
		const place = setup(t, runner);
		const result = place.run(...place.args("--patch", `${place.dir}/change.diff`, "--effort", "high"));
		assert.equal(result.stdout, `RUNNER: ${runner}\nREQUESTED_MODEL: ${MODELS[runner]}\nEFFECTIVE_MODEL: ${MODELS[runner]}\n\n${REPORT}\n`);
		assert.equal(result.stderr, `${runner} ${MODELS[runner]} started, deadline in 1800 s\n`);
		assert.equal(result.status, 0);
		assert.deepEqual(place.read("argv").replaceAll(/(?<=^@?)\/.*\/etabli-reviewer-[^/]+\//gm, "").split("\n").slice(0, -1), ARGV[runner]());
		assert.equal(place.read("stdin"), runner === "pi" ? "" : "Review.\nLast line: STATUS: complete\n\n\n## Pinned patch\n\n+added line\n");
		assert.equal(place.read("cwd").trim(), join(place.dir, "repo"));
		assert.equal(place.read("connectors"), "false");
		assert.deepEqual(readdirSync(join(place.dir, "tmp")), []);
	});

	test(`${runner} answers a prompt without a patch`, (t) => {
		const place = setup(t, runner);
		assert.equal(place.run(...place.args()).status, 0);
		if (runner === "pi") assert.match(place.read("argv"), /\n@.*\/etabli-reviewer-[^/]+\/prompt\.md\n$/);
		else assert.equal(place.read("stdin"), place.read("prompt.md"));
	});

	test(`${runner} gives no report when it fails`, (t) => {
		const failures = [
			[{ script: "echo early >&2; echo quota exceeded >&2; printf '%s\\n' b c d e >&2; exit 1" }, /exit 1 and no answer: quota exceeded\nb\nc\nd\ne\n$/],
			[{ stdout: "" }, /no answer/],
			[{ stdout: output[runner]("  \n") }, /no answer/],
			[{ stdout: "{broken\nplain text\nnull\n" }, /no answer/],
			[{ script: "kill -KILL $$" }, /SIGKILL and no answer/],
		];
		for (const [fake, reason] of failures) {
			const place = setup(t, runner, fake);
			const result = place.run(...place.args());
			assert.match(result.stderr, /^REVIEWER_UNAVAILABLE: /m);
			assert.match(result.stderr, reason);
			assert.deepEqual([result.status, result.stdout], [2, ""]);
		}
	});

	test(`${runner} gives no report when its answer is cut short`, (t) => {
		for (const text of ["A finding", "A finding\nSTATUS: truncated", "STATUS: complete\nmore", "**STATUS: complete**", "No STATUS: complete"]) {
			const place = setup(t, runner, { stdout: output[runner](text) });
			const result = place.run(...place.args());
			assert.ok(result.stderr.endsWith(`REVIEWER_VOID: the answer does not end with "STATUS: complete". This answer is no review:\n\n${text}\n`), result.stderr);
			assert.deepEqual([result.status, result.stdout], [4, ""]);
		}
	});
}

test("the reason of a failure comes from the harness", (t) => {
	const cases = {
		codex: [lines({ type: "error", message: "usage limit reached" }, { type: "turn.failed" }), "exit 1"],
		claude: [lines(think(MODELS.claude, REPORT), { type: "result", subtype: "error_during_execution", is_error: true, errors: ["usage limit reached"] }), "exit 0"],
		pi: [lines(reply("half an answer\nSTATUS: complete", "glm-5.4", { stopReason: "error", errorMessage: "usage limit reached" })), "exit 0"],
	};
	for (const [runner, [stdout, script]] of Object.entries(cases)) {
		const place = setup(t, runner, { stdout, script });
		const result = place.run(...place.args());
		assert.match(result.stderr, /^REVIEWER_UNAVAILABLE: .*: usage limit reached$/m, runner);
		assert.equal(result.status, 2);
	}
});

test("a report before the end of a failed run does not count", (t) => {
	const cases = [
		["codex", lines({ type: "thread.started", thread_id: THREAD }, say(REPORT), { type: "turn.failed", error: { message: "stream closed" } }), /exit 0 and no answer: stream closed$/m],
		["codex", lines({ type: "thread.started", thread_id: THREAD }, say(REPORT)), /exit 0 and no answer/],
		["claude", lines(think(MODELS.claude, REPORT)), /exit 0 and no answer/],
		["claude", lines(think(MODELS.claude, REPORT), { type: "result", subtype: "error_max_turns", errors: ["too long"] }), /exit 0 and no answer: too long$/m],
		["claude", lines(think(MODELS.claude, REPORT), { type: "result", subtype: "success", is_error: true, result: "API error" }), /exit 0 and no answer: API error$/m],
		["pi", lines(reply(REPORT, "glm-5.4", { stopReason: "aborted" })), /exit 0 and no answer: aborted$/m],
	];
	for (const [runner, stdout, reason] of cases) {
		const place = setup(t, runner, { stdout });
		const result = place.run(...place.args());
		assert.match(result.stderr, reason);
		assert.deepEqual([result.status, result.stdout], [2, ""]);
	}
});

test("a claude answer resumed at the length limit keeps its first part", (t) => {
	const place = setup(t, "claude", { stdout: lines({ type: "user" }, think(MODELS.claude, "Finding 1."), { type: "user", isSynthetic: true, message: { content: [{ type: "text", text: "Resume directly" }] } }, think(MODELS.claude, REPORT), { type: "result", subtype: "success", is_error: false, result: REPORT }) });
	assert.ok(place.run(...place.args()).stdout.endsWith(`: claude-opus-5-6\n\nFinding 1.\n${REPORT}\n`));
});

test("a pi answer that stops at the length limit is cut short, whatever its last line", (t) => {
	const place = setup(t, "pi", { stdout: lines(reply(REPORT, "glm-5.4", { stopReason: "length" })) });
	const result = place.run(...place.args());
	assert.ok(result.stderr.endsWith(`REVIEWER_VOID: the answer stops at the model's length limit. This answer is no review:\n\n${REPORT}\n`), result.stderr);
	assert.deepEqual([result.status, result.stdout], [4, ""]);
});

test("a long answer is printed whole", (t) => {
	const long = "finding\n".repeat(50_000);
	const good = setup(t, "claude", { stdout: output.claude(long + REPORT) });
	assert.ok(good.run(...good.args()).stdout.endsWith(`\n\n${long}${REPORT}\n`));
	const cut = setup(t, "claude", { stdout: output.claude(long) });
	assert.ok(cut.run(...cut.args()).stderr.endsWith(`\n\n${long}`));
});

test("codex may lose its connection and still answer", (t) => {
	const place = setup(t, "codex", { stdout: lines({ type: "thread.started", thread_id: THREAD }, { type: "error", message: "Reconnecting... 1/5" }, say(REPORT), { type: "turn.completed" }) });
	assert.equal(place.run(...place.args()).status, 0);
});

test("an answer from another model, or from an unknown one, does not count", (t) => {
	const cases = [
		["codex", { codexModel: "gpt-6-mini" }, "gpt-6.2-sol, gpt-6-mini"],
		["codex", { stdout: lines(say(REPORT), { type: "turn.completed" }) }, "unknown"],
		["claude", { stdout: output.claude(REPORT, "claude-sonnet-5-6") }, "claude-sonnet-5-6"],
		["claude", { stdout: output.claude(REPORT, "claude-opus-5-6-preview") }, "claude-opus-5-6-preview"],
		["claude", { stdout: output.claude(REPORT, null) }, "unknown"],
		["pi", { stdout: output.pi(REPORT, "glm-5.4-flash") }, "zai/glm-5.4-flash"],
		["pi", { stdout: lines(reply("", "glm-5.3"), reply(REPORT)) }, "zai/glm-5.3, zai/glm-5.4"],
		["pi", { stdout: lines(reply(REPORT, "glm-5.4", { responseModel: "glm-5.4-flash" })) }, "zai/glm-5.4-flash"],
	];
	for (const [runner, fake, effective] of cases) {
		const place = setup(t, runner, fake);
		const result = place.run(...place.args());
		assert.ok(result.stderr.endsWith(`REVIEWER_VOID: ${MODELS[runner]} was asked, ${effective} answered. This answer is no review:\n\n${REPORT}\n`), result.stderr);
		assert.deepEqual([result.status, result.stdout], [4, ""]);
	}
});

const TURN = "01a2a748-8102-73b1-bb07-5b45cee157db";
const OTHER_TURN = "01a2a748-9181-7793-8c98-16fff67118f5";
const context = (payload = {}) => ({ type: "turn_context", payload: { turn_id: TURN, root_turn_id: TURN, model: MODELS.codex, ...payload } });
/** Codex CLI 0.158.0 leaves the model out of a usage record. */
const usageOf = (payload = {}) => ({ type: "token_usage_record", payload: { thread_id: THREAD, turn_id: TURN, session_id: THREAD, root_turn_id: TURN, response_id: "resp_1", usage: { input_tokens: 1 }, ...payload } });

test("codex names the model of a usage record in the context of its turn", (t) => {
	const accepted = [
		[context(), usageOf(), usageOf()],
		[context(), usageOf({ model: null })],
		[usageOf(), context()],
		[context({ model: `${MODELS.codex}-2026-12-01` }), usageOf()],
		[context(), usageOf(), context({ turn_id: OTHER_TURN }), usageOf({ turn_id: OTHER_TURN })],
	];
	for (const codexRecords of accepted) {
		const place = setup(t, "codex", { codexRecords });
		const result = place.run(...place.args());
		assert.equal(result.status, 0, result.stderr);
		assert.ok(result.stdout.includes(`EFFECTIVE_MODEL: ${codexRecords.find(({ type }) => type === "turn_context").payload.model}\n`), result.stdout);
	}
});

const refused = {
	"no record names a model": [[context({ model: undefined }), usageOf()], [context({ model: undefined })], [usageOf()], []],
	"a usage record without a model matches no context": [
		[context(), usageOf({ turn_id: OTHER_TURN })],
		[context(), usageOf(), usageOf({ turn_id: OTHER_TURN })],
		...[undefined, null, ""].map((turn_id) => [context({ turn_id }), usageOf({ turn_id })]),
		[context({ turn_id: undefined }), usageOf()],
		[context(), context({ turn_id: OTHER_TURN, model: undefined }), usageOf({ turn_id: OTHER_TURN })],
	],
	"a record names another model": [
		[context(), usageOf({ model: "gpt-6-mini" })],
		[context({ model: "gpt-6-mini" }), usageOf()],
		[context(), usageOf(), context({ turn_id: OTHER_TURN, model: "gpt-6-mini" })],
		[context(), context({ model: "gpt-6-mini" }), usageOf()],
		[context(), usageOf({ model: "" })],
	],
};
for (const [reason, sessions] of Object.entries(refused)) {
	test(`codex gives no review when ${reason}`, (t) => {
		for (const codexRecords of sessions) {
			const place = setup(t, "codex", { codexRecords });
			const result = place.run(...place.args());
			assert.deepEqual([result.status, result.stdout], [4, ""], JSON.stringify(codexRecords));
			assert.match(result.stderr, /^REVIEWER_VOID: gpt-6\.2-sol was asked, .*answered\./m);
		}
	});
}

test("codex gives no review when it says anywhere that the model was rerouted", (t) => {
	const message = `model rerouted: ${MODELS.codex} -> gpt-6-mini (HighRiskCyberActivity)`;
	const printed = [{ type: "item.completed", item: { type: "error", message } }, { type: "error", message }, { type: "model_rerouted", to_model: "gpt-6-mini" }];
	const recorded = [{ type: "model_reroute", to_model: "gpt-6-mini" }, { type: "warning", message }];
	const cases = [
		...printed.map((event) => ({ stdout: lines({ type: "thread.started", thread_id: THREAD }, event, say(REPORT), { type: "turn.completed" }) })),
		...recorded.map((payload) => ({ codexRecords: [context(), usageOf(), { type: "event_msg", payload }] })),
		...[message, "warning: model was rerouted to gpt-6-mini", "Request ReRouted to gpt-6-mini"].map((said) => ({ script: `echo '${said}' >&2` })),
	];
	for (const fake of cases) {
		const place = setup(t, "codex", { codexRecords: [context(), usageOf()], ...fake });
		const result = place.run(...place.args());
		assert.deepEqual([result.status, result.stdout], [4, ""], JSON.stringify(fake));
		assert.match(result.stderr, /was asked, .*rerout.* answered/i);
	}
});

test("codex may speak of a reroute in its review", (t) => {
	const text = `The patch reroutes a call.\n\n${REPORT}`;
	const place = setup(t, "codex", { codexRecords: [context(), usageOf(), ...["user_message", "agent_message"].map((type) => ({ type: "event_msg", payload: { type, message: text } }))], stdout: output.codex(text) });
	assert.equal(place.run(...place.args()).status, 0);
});

test("codex keeps its sessions under CODEX_HOME", (t) => {
	const place = setup(t, "codex", { codexHome: "elsewhere" });
	assert.match(place.run(...place.args()).stderr, /gpt-6\.2-sol was asked, unknown answered/);
	mkdirSync(join(place.dir, "elsewhere"));
	renameSync(join(place.dir, ".codex/sessions"), join(place.dir, "elsewhere/sessions"));
	assert.equal(place.run(...place.args()).status, 0);
});

test("claude answers an alias with the full model id", (t) => {
	const place = setup(t, "claude");
	const [, , , , ...rest] = place.args();
	for (const alias of ["opus", "opus[1m]"]) assert.match(place.run("--runner", "claude", "--model", alias, ...rest).stdout, /^REQUESTED_MODEL: opus.*\nEFFECTIVE_MODEL: claude-opus-5-6$/m);
	for (const other of ["sonnet", "op"]) assert.equal(place.run("--runner", "claude", "--model", other, ...rest).status, 4);
});

test("a model answers under its dated name", (t) => {
	const claude = setup(t, "claude", { stdout: output.claude(REPORT, "claude-opus-5-6-20261114") });
	const [, , , , ...rest] = claude.args();
	for (const model of [MODELS.claude, "claude-opus-5-6-20261114"]) assert.match(claude.run("--runner", "claude", "--model", model, ...rest).stdout, /^EFFECTIVE_MODEL: claude-opus-5-6-20261114$/m);
	const pi = setup(t, "pi", { stdout: lines(reply(REPORT, "glm-5.4", { responseModel: "glm-5.4-20261114" })) });
	assert.match(pi.run(...pi.args()).stdout, /^EFFECTIVE_MODEL: zai\/glm-5\.4-20261114$/m);
});

test("pi reads the bytes that were checked, even if the files change", (t) => {
	const place = setup(t, "pi");
	writeFileSync(join(place.dir, "bin/pi"), `#!/bin/sh\ncd '${place.dir}'\necho other > prompt.md\necho other > change.diff\nfor last; do :; done\ncat "\${last#@}" > seen\ncat stdout\n`, { mode: 0o755 });
	assert.equal(place.run(...place.args("--patch", `${place.dir}/change.diff`)).status, 0);
	assert.equal(place.read("seen"), "+added line\n");
});

const STUBBORN = `(trap '' TERM; while :; do sleep 0.1; done) &\necho $! > pid`;

test("the deadline ends a reviewer that ignores TERM, and its children", async (t) => {
	const place = setup(t, "codex", { script: `${STUBBORN}\ntrap 'echo asked > term' TERM\nwhile :; do sleep 0.1; done` });
	const started = performance.now();
	const result = place.run(...place.args("--timeout", "3"));
	assert.match(result.stderr, /^REVIEWER_TIMEOUT: codex was stopped after 3 s/m);
	assert.deepEqual([result.status, result.stdout], [3, ""]);
	assert.ok(performance.now() - started < 15_000);
	assert.equal(place.read("repo/term"), "asked\n");
	assert.ok(await ends(place));
	assert.deepEqual(readdirSync(join(place.dir, "tmp")), []);
});

test("the deadline tells what the reviewer was waiting for", (t) => {
	const signIn = "Session expired. Open https://login.example.test and enter ABCD-EFGH";
	const cases = [
		["pi", { stdout: "", script: `head -c 1000000 /dev/zero | tr '\\0' x >&2; echo >&2; echo '${signIn}' >&2; exec sleep 30` }, signIn],
		["codex", { stdout: lines({ type: "thread.started", thread_id: THREAD }, { type: "error", message: signIn }), script: "exec sleep 30" }, `after 2 s: ${signIn}`],
		["claude", { stdout: "", script: "exec sleep 30" }, "after 2 s: it said nothing"],
	];
	for (const [runner, fake, end] of cases) {
		const place = setup(t, runner, fake);
		const result = place.run(...place.args("--timeout", "2"));
		assert.match(result.stderr, new RegExp(`^REVIEWER_TIMEOUT: ${runner} was stopped after 2 s: `, "m"));
		assert.ok(result.stderr.endsWith(`${end}\n`), result.stderr.slice(-200));
		assert.deepEqual([result.status, result.stdout], [3, ""]);
	}
});

test("an unreadable codex session record does not hide the deadline", (t) => {
	const place = setup(t, "codex", { stdout: lines({ type: "thread.started", thread_id: THREAD }, { type: "error", message: "sign in" }), script: "exec sleep 30" });
	const record = join(place.dir, ".codex/sessions/2026/12/24", `rollout-2026-12-24T10-00-00-${THREAD}.jsonl`);
	rmSync(record);
	mkdirSync(record);
	const result = place.run(...place.args("--timeout", "2"));
	assert.match(result.stderr, /^REVIEWER_TIMEOUT: codex was stopped after 2 s: sign in$/m);
	assert.deepEqual([result.status, result.stdout], [3, ""]);
});

test("a child left behind neither delays the report nor survives it", async (t) => {
	const place = setup(t, "pi", { script: STUBBORN });
	assert.equal(place.run(...place.args()).status, 0);
	assert.ok(await ends(place));
});

test("a child left behind ends even while nobody reads the report", async (t) => {
	const place = setup(t, "pi", { stdout: output.pi("finding\n".repeat(50_000) + REPORT), script: STUBBORN });
	const launcher = place.spawn(...place.args());
	t.after(() => launcher.kill("SIGKILL"));
	const pid = join(place.dir, "repo/pid");
	while (!existsSync(pid) || !place.read("repo/pid")) await sleep(20);
	assert.ok(await ends(place));
	assert.equal(launcher.exitCode, null);
	launcher.stdout.resume();
	assert.equal(await new Promise((resolve) => launcher.on("exit", resolve)), 0);
});

test("stopping the launcher stops the reviewer", async (t) => {
	for (const [signal, code] of [["SIGTERM", 143], ["SIGINT", 130], ["SIGHUP", 129], ["SIGQUIT", 131]]) {
		const place = setup(t, "claude", { script: "trap '' TERM; echo $$ > pid; sleep 30" });
		const launcher = place.spawn(...place.args());
		const ended = new Promise((resolve) => launcher.on("exit", resolve));
		while (!existsSync(join(place.dir, "repo/pid")) || !place.read("repo/pid")) await sleep(20);
		launcher.kill(signal);
		assert.equal(await ended, code);
		assert.ok(await ends(place));
		assert.deepEqual(readdirSync(join(place.dir, "tmp")), []);
	}
});

test("a bad call is refused before a reviewer starts", (t) => {
	const place = setup(t, "codex");
	writeFileSync(join(place.dir, "blank"), " \n");
	writeFileSync(join(place.dir, "open.md"), "Review.\n");
	spawnSync("mkfifo", [join(place.dir, "pipe")]);
	const good = { runner: "codex", model: "gpt-6.2-sol", "prompt-file": `${place.dir}/prompt.md` };
	const call = (change) => place.run(...Object.entries({ ...good, ...change }).flatMap(([name, value]) => (value === undefined ? [] : [`--${name}=${value}`])));
	const bad = [
		{ runner: undefined }, { runner: "auto" }, { model: undefined }, { model: "" }, { model: "-bad" }, { model: "a b" }, { model: "a\nEFFECTIVE_MODEL: b" },
		{ "prompt-file": undefined }, { "prompt-file": `${place.dir}/absent` }, { "prompt-file": place.dir }, { "prompt-file": `${place.dir}/pipe` }, { "prompt-file": `${place.dir}/blank` }, { "prompt-file": `${place.dir}/open.md` },
		{ patch: "" }, { patch: `${place.dir}/pipe` }, { patch: `${place.dir}/absent` }, { patch: `${place.dir}/blank` }, { timeout: "0" }, { timeout: "1.5" }, { timeout: "soon" }, { timeout: "" }, { timeout: "9999999" }, { packet: "x" },
	];
	for (const change of bad) {
		const result = call(change);
		assert.match(result.stderr, /^REVIEWER_UNAVAILABLE: /, JSON.stringify(change));
		assert.doesNotMatch(result.stderr, /^ +at /m, JSON.stringify(change));
		assert.deepEqual([result.status, result.stdout], [2, ""]);
	}
	assert.equal(existsSync(join(place.dir, "argv")), false);
	assert.deepEqual(readdirSync(join(place.dir, "tmp")), []);
	assert.equal(call({}).status, 0);
});

test("a missing harness is unavailable", (t) => {
	const place = setup(t, "codex");
	rmSync(join(place.dir, "bin/codex"));
	const result = spawnSync(process.execPath, [SCRIPT, ...place.args()], { encoding: "utf8", env: { HOME: place.dir, TMPDIR: join(place.dir, "tmp"), PATH: join(place.dir, "bin") } });
	assert.match(result.stderr, /^REVIEWER_UNAVAILABLE: cannot start codex: /m);
	assert.equal(result.status, 2);
	assert.deepEqual(readdirSync(join(place.dir, "tmp")), []);
});

test("a failure of the launcher itself is unavailable", (t) => {
	const place = setup(t, "codex");
	rmSync(join(place.dir, "tmp"), { recursive: true });
	const result = place.run(...place.args());
	assert.match(result.stderr, /^REVIEWER_UNAVAILABLE: Error: ENOENT.*etabli-reviewer-/m);
	assert.deepEqual([result.status, result.stdout], [2, ""]);
});

test("--author-family refuses same-family reviewers unless --same-family-fallback is set", (t) => {
	const place = setup(t, "pi");
	const refused = place.run("--author-family", "qwen", "--runner", "pi", "--model", "basalt-local/qwen4-35b-a3b-abliterated", "--prompt-file", `${place.dir}/prompt.md`);
	assert.equal(refused.status, 2);
	assert.match(refused.stderr, /^REVIEWER_UNAVAILABLE: same-family reviewer .* refused for author family qwen/m);
	assert.equal(existsSync(join(place.dir, "argv")), false);
	const cross = place.run("--author-family", "qwen", ...place.args());
	assert.equal(cross.status, 0);
});

test("--axis logic auto-inlines the hunter template and --diff-base builds a clean patch", (t) => {
	const place = setup(t, "pi");
	const repo = join(place.dir, "repo");
	spawnSync("git", ["init", "-q", "-b", "main"], { cwd: repo });
	spawnSync("git", ["config", "user.email", "t@local"], { cwd: repo });
	spawnSync("git", ["config", "user.name", "Test"], { cwd: repo });
	writeFileSync(join(repo, "app.ts"), "export const v = 1;\n");
	spawnSync("git", ["add", "app.ts"], { cwd: repo });
	spawnSync("git", ["commit", "-q", "-m", "init"], { cwd: repo });
	const baseSha = spawnSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).stdout.trim();
	writeFileSync(join(repo, "app.ts"), "export const v = 2;\n");
	mkdirSync(join(repo, "dist"), { recursive: true });
	writeFileSync(join(repo, "dist/bundle.js"), "console.log('noise');\n");
	writeFileSync(join(repo, "bun.lock"), "lock noise\n");
	spawnSync("git", ["add", "app.ts", "dist/bundle.js", "bun.lock"], { cwd: repo });
	spawnSync("git", ["commit", "-q", "-m", "change"], { cwd: repo });
	const res = place.run("--author-family", "qwen", "--axis", "logic", "--intent", "Bump v", "--standards", "yes", "--diff-base", baseSha, "--runner", "pi", "--model", MODELS.pi);
	assert.equal(res.status, 0, res.stderr);
	assert.match(res.stdout, /EFFECTIVE_MODEL: zai\/glm-5\.4/);
});

test("--axis visual attaches images, writes --usage-out, and refuses local Qwen", (t) => {
	const place = setup(t, "codex");
	const shotsDir = join(place.dir, "repo/screenshots");
	mkdirSync(shotsDir, { recursive: true });
	writeFileSync(join(shotsDir, "01-menu.png"), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
	writeFileSync(join(shotsDir, "02-play.png"), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
	const refusedQwen = place.run("--axis", "visual", "--images", shotsDir, "--runner", "pi", "--model", "basalt-local/qwen4-35b-a3b-abliterated");
	assert.equal(refusedQwen.status, 2);
	assert.match(refusedQwen.stderr, /visual axis requires a frontier vision model/);
	const missingImg = place.run("--axis", "visual", "--runner", "codex", "--model", MODELS.codex);
	assert.equal(missingImg.status, 2);
	assert.match(missingImg.stderr, /--axis visual requires --images/);
	const usageOut = join(place.dir, "usage.json");
	const res = place.run("--axis", "visual", "--images", shotsDir, "--intent", "Check game UI", "--usage-out", usageOut, "--runner", "codex", "--model", MODELS.codex);
	assert.equal(res.status, 0, res.stderr);
	const argv = place.read("argv");
	assert.match(argv, /--image/);
	assert.match(argv, /01-menu\.png/);
	assert.match(argv, /02-play\.png/);
	const usage = JSON.parse(readFileSync(usageOut, "utf8"));
	assert.equal(usage.runner, "codex");
	assert.equal(usage.requested_model, MODELS.codex);
});

/** A repository with one commit to review, and `run-reviewer --report-out` on it. */
function reportSetup(t, runner = "pi", fake) {
	const place = setup(t, runner, fake);
	const cwd = join(place.dir, "repo");
	const git = (...args) => spawnSync("git", ["-c", "user.email=t@local", "-c", "user.name=Test", ...args], { cwd, encoding: "utf8" }).stdout.trim();
	const commit = (files) => {
		for (const [name, text] of Object.entries(files)) writeFileSync(join(cwd, name), text);
		git("add", ".");
		git("commit", "-q", "-m", "change");
		return git("rev-parse", "HEAD");
	};
	git("init", "-q", "-b", "main");
	const base = commit({ "app.ts": "export const v = 1;\n" });
	const head = commit({ "app.ts": "export const v = 2;\n", "bun.lock": "lock\n" });
	const file = join(place.dir, "report.json");
	const args = (change = {}) =>
		Object.entries({ runner, model: MODELS[runner], axis: "logic", "diff-base": base, "author-family": runner === "claude" ? "openai" : "anthropic", "report-out": file, ...change }).flatMap(([name, value]) => (value === undefined ? [] : [`--${name}=${value}`]));
	return { ...place, cwd, base, head, file, args, report: () => JSON.parse(readFileSync(file, "utf8")) };
}
const answered = (findings, questions = "None.", verdict = "Verdict: GO") => `\n\nFindings\n\n${findings}\n\n### Open questions\n\n${questions}\n\n### Lens table\n\n| Lens | Checked | Found |\n| high / a | b | c |\n\n### Deciding-code table\n\n| a | b |\n\nExtra-lens: no\n\n${verdict}\nSTATUS: complete`;

test("--report-out tells a program what was reviewed, by whom, and what was found", (t) => {
	const cases = [
		["No findings.", "None.", "GO", [], []],
		["severity / medium  \nfile / `a.rs`  \nissue / It breaks.\nseverity / low\nfile / b.rs\nissue / Unclear.", "None.", "BLOCK", [["medium", /It breaks\.$/], ["low", /Unclear\.$/]], []],
		["severity: high  \nfile: `a.rs`  \nissue: It breaks.\n\nseverity: low\nfile: b.rs", "- **Potential low.** Maybe.\n- Something else.\n- A low limit loses writes. Potential severity: high.", "BLOCK", [["high", /It breaks\.$/], ["low", /b\.rs$/]], ["low", "high", "high"]],
		["**1**\n\nseverity: high\nfile: a.rs\nissue: It breaks.\n\n**2**\nseverity: low\nfile: b.rs", "None.", "BLOCK", [["high", /It breaks\.\n\n\*\*2\*\*$/], ["low", /b\.rs$/]], []],
		["medium / `a.rs` / 3 / Wrong / Bad / Why / Fix\n\n**high** / b.rs / 4 / Worse", "None.", "GO WITH NOTES", [["medium", /Fix$/], ["high", /Worse$/]], []],
		["No findings.", "None. The build from a clean checkout was not verified.", "GO", [], []],
		["No findings.", "**None.** Every candidate was refuted by the code opened.", "GO", [], []],
		["No findings.", "None of the callers checks the lock: is it safe?", "BLOCK", [], ["high"]],
		["No findings.", "None. But who holds the lock when the write fails?", "BLOCK", [], ["high"]],
		["No findings.", "None. A missing lock loses writes, potential severity medium.", "BLOCK", [], ["medium"]],
		["No findings.", "None. No high-severity issue was left out, and the risk is low.", "GO", [], []],
		["No findings.", "None. **High.** The lock is lost when the write fails.", "BLOCK", [], ["high"]],
		["No findings.", "None. The lock is lost when the write fails (low).", "GO WITH NOTES", [], ["low"]],
	];
	for (const [findings, questions, verdict, wanted, open] of cases) {
		const place = reportSetup(t, "pi", { stdout: output.pi(answered(findings, questions, `Verdict: ${verdict}  `)) });
		const result = place.run(...place.args());
		assert.equal(result.status, 0, result.stderr);
		const report = place.report();
		assert.deepEqual(
			[report.schema_version, report.status, report.reason, report.runner, report.axis, report.requested_model, report.effective_model, report.reviewer_family, report.author_family],
			[1, "complete", null, "pi", "logic", MODELS.pi, MODELS.pi, "zai", "anthropic"],
		);
		assert.deepEqual([report.base, report.head, report.not_reviewed, report.verdict], [place.base, place.head, ["bun.lock"], verdict]);
		assert.deepEqual(report.findings.map(({ severity }) => severity), wanted.map(([severity]) => severity));
		wanted.forEach(([, text], index) => assert.match(report.findings[index].text, text));
		assert.deepEqual(report.open_questions.map(({ severity }) => severity), open);
		assert.ok(result.stdout.endsWith(`\n\n${report.answer}\n`));
	}
});

test("the reviewer is told which files the patch leaves out, and reads them when nothing else changed", (t) => {
	const place = reportSetup(t, "codex", { stdout: lines(say(answered("No findings.")), { type: "turn.completed" }) });
	place.run(...place.args());
	assert.match(place.read("stdin"), /\nMade by: git diff [0-9a-f]{40} [0-9a-f]{40}\nAlso changed, and left out of this patch: bun\.lock\n\ndiff --git a\/app\.ts/);
	writeFileSync(join(place.cwd, "bun.lock"), "newer\n");
	spawnSync("git", ["-c", "user.email=t@local", "-c", "user.name=Test", "commit", "-qam", "lock"], { cwd: place.cwd });
	place.run(...place.args({ "diff-base": place.head }));
	assert.match(place.read("stdin"), /^\+newer$/m);
	assert.deepEqual(place.report().not_reviewed, []);
});

test("a report that answers earlier scope objections is read like any other", (t) => {
	const findings = "severity: high\nfile: folder-b/limits.ts\nissue: Outside the scope.";
	for (const [found, answer, verdict, wanted] of [["No findings.", "- resolved: `git diff a...b -- folder-b` is empty", "GO", []], [findings, "- stands:\n-export const limit = 50;\n+export const limit = 90;", "BLOCK", ["high"]]]) {
		const text = answered(found, "None.", `Verdict: ${verdict}`).replace("Extra-lens:", `### Earlier scope objections\n\n${answer}\n\nExtra-lens:`);
		const place = reportSetup(t, "pi", { stdout: output.pi(text) });
		place.run(...place.args());
		const { status, verdict: given, findings: read, open_questions } = place.report();
		assert.deepEqual([status, given, read.map(({ severity }) => severity), open_questions], ["complete", verdict, wanted, []]);
	}
});

test("the patch holds the commits of the branch and the edits of its merges, never the commits of its base", (t) => {
	const place = reportSetup(t, "codex", { stdout: lines(say(answered("No findings.")), { type: "turn.completed" }) });
	const git = (...args) => spawnSync("git", ["-c", "user.email=t@local", "-c", "user.name=Test", ...args], { cwd: place.cwd, encoding: "utf8" }).stdout.trim();
	const write = (name, text) => {
		writeFileSync(join(place.cwd, name), text);
		git("add", ".");
	};
	git("branch", "feature");
	write("limits.ts", "export const limit = 50;\n");
	write("yarn.lock", "base lock\n");
	git("commit", "-qm", "base moves");
	const base = git("rev-parse", "HEAD");
	const forkPoint = place.head;
	git("checkout", "-q", "feature");
	write("app.ts", "export const v = 3;\n");
	git("commit", "-qm", "feature");
	const patch = (report = true) => {
		const change = report ? {} : { "report-out": undefined };
		const result = place.run(...place.args({ "diff-base": base, ...change }));
		if (report) assert.deepEqual([place.report().base, place.report().not_reviewed], [base, []], result.stderr);
		return place.read("stdin").split("## Pinned patch")[1];
	};
	for (const report of [true, false]) {
		assert.match(patch(report), new RegExp(`Made by: git diff ${forkPoint}[\\s\\S]*\\+export const v = 3;`));
		assert.doesNotMatch(patch(report), /limits\.ts|yarn\.lock/);
	}
	const shallow = join(place.cwd, ".git", "shallow");
	writeFileSync(shallow, `${base}\n${git("rev-parse", "HEAD")}\n`);
	for (const change of [{}, { "report-out": undefined }]) {
		const result = place.run(...place.args({ "diff-base": base, ...change }));
		assert.equal(result.status, 2);
		assert.match(result.stderr, /REVIEWER_UNAVAILABLE: .*have no common ancestor here: fetch the missing history/);
	}
	rmSync(shallow);
	git("merge", "-q", "--no-ff", "-m", "merge", "main");
	assert.match(patch(), new RegExp(`Made by: git diff ${base} `));
	assert.doesNotMatch(patch(), /limits\.ts/);
	for (const [text, line] of [["export const limit = 90;\n", "+export const limit = 90;"], ["", "-export const limit = 50;"]]) {
		write("limits.ts", text);
		git("commit", "-q", "--amend", "--no-edit");
		assert.ok(patch().includes(`\n${line}\n`));
	}
});

test("a clean Threat report keeps its paragraph on the attacker", (t) => {
	const text = "Findings\n\nNo findings.\n\nThe protected asset is the queue. A caller controls its name.\n\n### Deciding inputs\n\n| a | b |\n\n### Reused guards\n\nnone\n\n### Deferrals\n\nnone\n\n### Entry-point inventory\n\nnone\n\n### Rollout\n\nnone\n\n### Attack tests\n\nnone\n\nVerdict: GO\nSTATUS: complete";
	const place = reportSetup(t, "pi", { stdout: output.pi(text) });
	assert.equal(place.run(...place.args({ axis: "threat" })).status, 0);
	assert.deepEqual([place.report().status, place.report().findings], ["complete", []]);
	assert.equal(place.run(...place.args()).status, 0);
	assert.equal(place.report().status, "incomplete");
});

test("a report is incomplete unless the review ended, from the model asked, in a form that is read", async (t) => {
	const cases = [
		[{ stdout: output.pi(answered("No findings."), "glm-5.4-flash") }, 4, /was asked, zai\/glm-5\.4-flash answered/],
		[{ stdout: lines(reply(answered("No findings."), "glm-5.4", { stopReason: "length" })) }, 4, /length limit/],
		[{ stdout: output.pi("Findings\n\nNo findings.\nSTATUS: truncated") }, 4, /does not end with/],
		[{ script: "exit 1", stdout: "" }, 2, /^REVIEWER_UNAVAILABLE/],
		[{ stdout: output.pi(answered("The code looks wrong in a.rs.")) }, 0, /findings are in a form/],
		[{ stdout: output.pi(answered("severity: low\nfile: a.rs\n\nSeverity — High\nfile: b.rs")) }, 0, /findings are in a form/],
		[{ stdout: output.pi(answered("severity: low\nfile: a.rs\nissue: x\nhigh severity: b.rs loses data")) }, 0, /findings are in a form/],
		[{ stdout: output.pi(answered("severity: low\nfile: a.rs\nissue: x\n\n2. Another one\nfile: b.rs\nissue: y")) }, 0, /findings are in a form/],
		[{ stdout: output.pi(answered("low / a.rs / 1 / x / y / z / w\n\n2. Another one\nfile: b.rs\nissue: y")) }, 0, /findings are in a form/],
		[{ stdout: output.pi("Findings\n\nNo findings.\n\nVerdict: GO\nSTATUS: complete") }, 0, /has no "Open questions"/],
		[{ stdout: output.pi(answered("low / a.rs / 1 / x / y\n\ncritical / b.rs / 2 / x / y")) }, 0, /findings are in a form/],
		[{ stdout: output.pi(answered("No findings.\n\n### Additional findings\n\nseverity: high\nfile: b.rs")) }, 0, /findings are in a form/],
		[{ stdout: output.pi(answered("No findings.\n\nseverity: high\nfile: b.rs")) }, 0, /findings are in a form/],
		[{ stdout: output.pi(answered("")) }, 0, /findings are in a form/],
		[{ stdout: output.pi(answered("**1**\n\n**2**")) }, 0, /findings are in a form/],
		[{ stdout: output.pi(answered("No findings.\n\nExcept in b.rs, which loses data.")) }, 0, /findings are in a form/],
		[{ stdout: output.pi(answered("No findings.", "None.", "Verdict: GO\n\nVerdict: maybe")) }, 0, /does not end with a verdict/],
		[{ stdout: output.pi(answered("No findings.", "None.", "")) }, 0, /does not end with a verdict/],
	];
	for (const [fake, status, reason] of cases) {
		const place = reportSetup(t, "pi", fake);
		writeFileSync(place.file, '{"status":"complete"}');
		assert.equal(place.run(...place.args()).status, status);
		assert.equal(place.report().status, "incomplete");
		assert.match(place.report().reason, reason);
	}
	const place = reportSetup(t, "codex", { stdout: lines(say(answered("No findings.")), { type: "turn.completed" }) });
	assert.equal(place.run(...place.args()).status, 4);
	assert.deepEqual([place.report().status, place.report().effective_model], ["incomplete", "unknown"]);

	const stopped = reportSetup(t, "pi", { script: "echo $$ > pid; sleep 30" });
	writeFileSync(stopped.file, '{"status":"complete"}');
	const launcher = stopped.spawn(...stopped.args());
	const ended = new Promise((resolve) => launcher.on("exit", resolve));
	while (launcher.exitCode === null && launcher.signalCode === null && (!existsSync(join(stopped.cwd, "pid")) || !stopped.read("repo/pid"))) await sleep(20);
	assert.deepEqual([launcher.exitCode, launcher.signalCode], [null, null]);
	launcher.kill("SIGKILL");
	await ended;
	process.kill(Number(stopped.read("repo/pid")), "SIGKILL");
	assert.deepEqual([stopped.report().status, stopped.report().reason], ["incomplete", "the review has not ended"]);
});

test("--report-out refuses a review that no commit or author pins", (t) => {
	const place = reportSetup(t);
	for (const change of [{ axis: undefined, "prompt-file": join(place.dir, "prompt.md") }, { axis: "visual" }, { "prompt-file": join(place.dir, "prompt.md") }, { "diff-base": undefined }, { patch: join(place.dir, "change.diff") }, { "author-family": undefined }, { "author-family": "claude" }, { "diff-base": "absent" }]) {
		const result = place.run(...place.args(change));
		assert.deepEqual([result.status, result.stdout], [2, ""], JSON.stringify(change));
		assert.equal(place.report().status, "incomplete");
	}
	writeFileSync(place.file, '{"status":"complete"}');
	assert.equal(place.run(...place.args(), "--packet=x").status, 2);
	assert.equal(place.report().status, "incomplete", "a call that cannot be parsed leaves no earlier report");
	for (const nameless of [["--report-out="], ["--report-out"]]) {
		const result = place.run(...place.args({ "report-out": undefined }), ...nameless);
		assert.deepEqual([result.status, result.stdout], [2, ""], nameless[0]);
	}
	const closed = reportSetup(t, "pi", { stdout: output.pi(answered(`No findings.\n`, "x".repeat(2_000_000))) });
	const early = spawnSync("bash", ["-c", 'set -o pipefail; "$@" | head -c 0', "_", process.execPath, SCRIPT, ...closed.args()], { cwd: closed.cwd, env: closed.env, encoding: "utf8" });
	assert.match(early.stderr, /REVIEWER_UNAVAILABLE: .*EPIPE/);
	assert.equal(closed.report().status, "incomplete", "an answer nobody could read is no success");
	mkdirSync(join(place.cwd, "sub"));
	const below = spawnSync(process.execPath, [SCRIPT, ...place.args()], { cwd: join(place.cwd, "sub"), encoding: "utf8" });
	assert.match(below.stderr, /from the top of the repository/);
	assert.match(place.run(...place.args({ "usage-out": place.file })).stderr, /need two files/);
	spawnSync("mkfifo", [join(place.dir, "pipe")]);
	assert.match(place.run(...place.args({ "report-out": join(place.dir, "pipe") })).stderr, /not a regular file/);
	const inside = reportSetup(t, "pi", { stdout: output.pi(answered("No findings.")) });
	assert.equal(inside.run(...inside.args({ "report-out": "report.json" })).status, 0, "its own report is no uncommitted change");
	writeFileSync(join(place.cwd, "notes.md"), "untracked\n");
	assert.match(place.run(...place.args()).stderr, /every new file/);
	rmSync(join(place.cwd, "notes.md"));
	writeFileSync(join(place.cwd, "app.ts"), "export const v = 3;\n");
	assert.match(place.run(...place.args()).stderr, /commit the change first/);
	assert.match(place.run(...place.args({ "report-out": join(place.dir, "absent/report.json") })).stderr, /^REVIEWER_UNAVAILABLE: --report-out cannot be written/m);
	assert.equal(existsSync(join(place.dir, "argv")), false);
});

test("--help prints the usage", () => {
	const result = spawnSync(process.execPath, [SCRIPT, "--help"], { encoding: "utf8" });
	assert.match(result.stdout, /^Usage: run-reviewer /);
	assert.equal(result.status, 0);
});

test("a complete axis report without the trailing STATUS line is still accepted, while truncated or incomplete ones stay void", (t) => {
	const withoutStatus = answered("No findings.").replace(/\nSTATUS: complete$/, "");
	const ok = reportSetup(t, "pi", { stdout: output.pi(withoutStatus) });
	assert.equal(ok.run(...ok.args()).status, 0);
	assert.deepEqual([ok.report().status, ok.report().verdict, ok.report().findings], ["complete", "GO", []]);

	const threatWithoutStatus = [
		"Findings",
		"",
		"No findings.",
		"",
		"Attacker model paragraph.",
		"",
		"### Deciding inputs",
		"x",
		"### Reused guards",
		"x",
		"### Deferrals",
		"x",
		"### Entry-point inventory",
		"x",
		"### Rollout",
		"x",
		"### Attack tests",
		"None.",
		"",
		"Verdict: GO WITH NOTES",
	].join("\n");
	const threatOk = reportSetup(t, "pi", { stdout: output.pi(threatWithoutStatus) });
	assert.equal(threatOk.run(...threatOk.args({ axis: "threat" })).status, 0);
	assert.deepEqual([threatOk.report().status, threatOk.report().verdict], ["complete", "GO WITH NOTES"]);

	const cutWithoutStatus = reportSetup(t, "pi", { stdout: lines(reply(withoutStatus, "glm-5.4", { stopReason: "length" })) });
	assert.equal(cutWithoutStatus.run(...cutWithoutStatus.args()).status, 4);
	assert.equal(cutWithoutStatus.report().status, "incomplete");

	const missingSecWithoutStatus = reportSetup(t, "pi", { stdout: output.pi("Findings\n\nNo findings.\n\nVerdict: GO") });
	assert.equal(missingSecWithoutStatus.run(...missingSecWithoutStatus.args()).status, 4);
	assert.equal(missingSecWithoutStatus.report().status, "incomplete");

	const emptyTablesWithoutStatus = [
		"Findings",
		"",
		"No findings.",
		"",
		"### Open questions",
		"None.",
		"",
		"### Lens table",
		"| Lens | Checked | Found |",
		"| --- | --- | --- |",
		"",
		"### Deciding-code table",
		"| Changed | File |",
		"| --- | --- |",
		"",
		"Extra-lens: no",
		"",
		"Verdict: GO",
	].join("\n");
	const emptyTables = reportSetup(t, "pi", { stdout: output.pi(emptyTablesWithoutStatus) });
	assert.equal(emptyTables.run(...emptyTables.args()).status, 4);
	assert.equal(emptyTables.report().status, "incomplete");

	const emptySectionWithoutStatus = emptyTablesWithoutStatus.replace("| Lens | Checked | Found |\n| --- | --- | --- |", "").replace("| Changed | File |\n| --- | --- |", "");
	const emptySec = reportSetup(t, "pi", { stdout: output.pi(emptySectionWithoutStatus) });
	assert.equal(emptySec.run(...emptySec.args()).status, 4);
	assert.equal(emptySec.report().status, "incomplete");

	const interrogativeVerdict = answered("No findings.", "None.", "Verdict: GO?").replace(/\nSTATUS: complete$/, "");
	const badVerdict = reportSetup(t, "pi", { stdout: output.pi(interrogativeVerdict) });
	assert.equal(badVerdict.run(...badVerdict.args()).status, 4);
	assert.equal(badVerdict.report().status, "incomplete");

	for (const decorated of ["Verdict: **GO** ✅", "Verdict: (GO)"]) {
		const validDecorated = reportSetup(t, "pi", { stdout: output.pi(answered("No findings.", "None.", decorated)) });
		assert.equal(validDecorated.run(...validDecorated.args()).status, 0, decorated);
		assert.equal(validDecorated.report().verdict, "GO", decorated);
	}

	for (const truncatedReport of [
		`${withoutStatus.replace(/\nVerdict: GO$/, "")}\nSTATUS: truncated\n\nVerdict: GO`,
		`${withoutStatus.replace(/\nVerdict: GO$/, "")}\n**STATUS**: truncated\n\nVerdict: GO`,
		`${withoutStatus.replace(/\nVerdict: GO$/, "")}\n\`STATUS\`: truncated\n\nVerdict: GO`,
		`STATUS: truncated\n${withoutStatus}`,
	]) {
		const trunc = reportSetup(t, "pi", { stdout: output.pi(truncatedReport) });
		assert.equal(trunc.run(...trunc.args()).status, 4);
		assert.equal(trunc.report().status, "incomplete");
	}
});

test("Open questions ignores None with colon or dash remarks, but keeps graded or interrogative remarks", (t) => {
	for (const remark of ["None: clean-checkout tests were not run.", "None — build checked elsewhere.", "None - no runtime ambiguity."]) {
		const place = reportSetup(t, "pi", { stdout: output.pi(answered("No findings.", remark)) });
		assert.equal(place.run(...place.args()).status, 0);
		assert.deepEqual(place.report().open_questions, [], remark);
	}
	for (const realQuestion of [
		"None: could this fail on empty input?",
		"None — severity: high on edge case.",
		"None: High. The lock is lost when the write fails.",
		"None: see below\n+ Missing guard on empty input",
		"None-blocking: the write is dropped under retry.",
		"None: see below\n• Missing guard on empty input",
		"None: see below\n\nA follow-up paragraph with high impact.",
		"None: see below\n| high | lock lost |",
		"None — the lock is lost, potential severity is high.",
	]) {
		const place = reportSetup(t, "pi", { stdout: output.pi(answered("No findings.", realQuestion)) });
		assert.equal(place.run(...place.args()).status, 0);
		assert.ok(place.report().open_questions.length >= 1, realQuestion);
	}
});
