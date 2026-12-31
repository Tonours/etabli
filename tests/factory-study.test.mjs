import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, truncateSync, symlinkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

const SCRIPT = join(dirname(import.meta.dirname), "scripts/factory-study");
const AT = "2026-12-29T06:00:00.000Z";
const later = (seconds) => new Date(Date.parse(AT) + seconds * 1000).toISOString();
const lines = (...events) => events.map((event) => `${JSON.stringify(event)}\n`).join("");
/** In two parts, so that no secret scanner takes this file for a leak. */
const TOKEN = `ghp_${"0123456789".repeat(2)}`;
const QUOTE = "npm test ended with a missing fixture";

const improvement = (more = {}) => ({
	slug: "name-the-fixture",
	target: "rules",
	metric: "check",
	remedy: "test",
	title: "Nommer la fixture",
	cause: "La fixture manque.",
	evidence: [{ order: "o1", quote: QUOTE }],
	request: "Say which fixture a test needs.",
	proof: "The replayed situation fails before.",
	...more,
});
const answer = (...improvements) => `\`\`\`json\n${JSON.stringify({ improvements })}\n\`\`\`\n\nSTATUS: complete`;

/** A home with the transcript of one order, and a `claude` that keeps what it was asked and gives `reply`. */
function setup(t, reply = answer(improvement()), { claude = "exit 0" } = {}) {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "factory-study-test-")));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const cwd = join(dir, "threads/web/t1");
	const traces = join(dir, ".claude/projects", cwd.replace(/[^A-Za-z0-9]/g, "-"));
	for (const path of [join(dir, "bin"), join(dir, "tmp"), join(traces, "abc/subagents")]) mkdirSync(path, { recursive: true });
	const call = (id, seconds, name, input, output, error = false) => [
		{ type: "assistant", timestamp: later(seconds), requestId: id, message: { usage: { input_tokens: 1000, output_tokens: 50 }, content: [{ type: "tool_use", id, name, input }] } },
		{ type: "user", timestamp: later(seconds + 30), message: { content: [{ type: "tool_result", tool_use_id: id, is_error: error, content: output }] } },
	];
	const read = [1, 2, 3].flatMap((n) => call(`r${n}`, n * 100, "Read", { file_path: `${dir}/app.ts` }, "code"));
	writeFileSync(
		join(traces, "abc.jsonl"),
		lines(
			{ type: "user", timestamp: AT, message: { content: `Fix it. Ask someone@example.org, token ${TOKEN}` } },
			...call("c1", 10, "Bash", { command: `API_KEY=${"abc".repeat(4)} npm test` }, QUOTE, true),
			...read,
			{ type: "assistant", timestamp: later(400), message: { content: [{ type: "text", text: "Done, 12 tokens: 123456789." }] } },
		),
	);
	writeFileSync(join(traces, "abc/subagents/agent-x.jsonl"), lines({ type: "user", timestamp: later(20), message: { content: "Map the area." } }));
	const order = { id: "o1", project: "web", slug: "fix-it", request: "Fix it.", phase: "delivered", facts: [{ kind: "submit", by: "agent", at: AT, body: { checks: "npm test" } }], sessions: [{ harness: "claude", cwd }] };
	const input = { targets: [{ name: "rules", about: "what agents read" }], settled: [{ title: "Old idea of me@example.org", state: "dismissed" }], orders: [order] };
	const said = { model: "claude-opus-5-6", content: [{ type: "text", text: reply }] };
	writeFileSync(join(dir, "stdout"), lines({ type: "assistant", message: said }, { type: "result", subtype: "success", is_error: false, result: reply, usage: { input_tokens: 9, output_tokens: 1 } }));
	const kept = (name) => `printf '%s\\n' "$@" > '${dir}/${name}'`;
	for (const [name, script] of [["claude", `${kept("claude")}; cat > '${dir}/asked'; ls > '${dir}/seen'; pwd > '${dir}/folder'; cat '${dir}/stdout'; ${claude}`], ["codex", `${kept("codex")}; exit 1`]]) {
		writeFileSync(join(dir, "bin", name), `#!/bin/sh\n${script}\n`);
		chmodSync(join(dir, "bin", name), 0o755);
	}
	const env = { ...process.env, HOME: dir, TMPDIR: join(dir, "tmp"), PATH: `${dir}/bin:${process.env.PATH}` };
	delete env.CLAUDE_CONFIG_DIR;
	delete env.CODEX_HOME;
	return {
		dir,
		input,
		order,
		read: (name) => readFileSync(join(dir, name), "utf8"),
		report: () => JSON.parse(readFileSync(join(dir, "out.json"), "utf8")),
		run: (...more) => {
			writeFileSync(join(dir, "in.json"), JSON.stringify(input));
			return spawnSync(process.execPath, [SCRIPT, "--orders", join(dir, "in.json"), ...(more.length ? more : ["--out", join(dir, "out.json")])], { env, encoding: "utf8", timeout: 20_000 });
		},
	};
}

test("a digest counts what cost the order and says nothing private", (t) => {
	const place = setup(t);
	const folder = join(place.dir, "digest");
	mkdirSync(folder);
	assert.equal(place.run("--digest", folder).status, 0);
	const text = readFileSync(join(folder, "o1.md"), "utf8");
	assert.match(text, /sessions 1, subagents 1, tool calls 4, failed 1/);
	assert.match(text, /tokens: 4000 fresh, 0 from cache, 200 written/);
	assert.match(text, /3 x ~\/app\.ts/);
	assert.match(text, /30 s at 06:00:10: Bash/);
	assert.match(text, /CALL Bash .*\n {4}30 s -> FAILED npm test ended/);
	assert.match(text, /tokens: 123456789/);
	assert.match(text, /API_KEY=<secret>/);
	for (const secret of ["someone@example.org", "ghp_0123", "abcabc", place.dir]) assert.ok(!text.includes(secret), secret);
	assert.equal(existsSync(join(place.dir, "asked")), false);
});

test("a secret between quotes goes whole, escaped or cut", (t) => {
	const place = setup(t);
	const folder = join(place.dir, "digest");
	mkdirSync(folder);
	const words = "correct horse battery staple";
	place.order.request = [`PASSWORD="${words}"`, `{"client_secret": "a \\"${words}"}`, `api_key='${words}' kept`, JSON.stringify({ command: `DB_PASSWORD="${words}" run` })].join("\n");
	place.order.facts[0].body = { checks: `${"x".repeat(2950)} PASSWORD="${words} ${words}"` };
	assert.equal(place.run("--digest", folder).status, 0);
	const text = readFileSync(join(folder, "o1.md"), "utf8");
	for (const word of words.split(" ")) assert.ok(!text.includes(word), word);
	assert.match(text, /api_key=<secret> kept/);
	assert.match(text, /DB_PASSWORD=<secret> run/);
});

test("an order has the traces of its own time, and a folder without one is said", (t) => {
	const place = setup(t);
	const folder = join(place.dir, "digest");
	mkdirSync(folder);
	const [session] = place.order.sessions;
	place.order.sessions = [{ ...session, from: later(150), to: later(250) }];
	assert.equal(place.run("--digest", folder).status, 0);
	const text = readFileSync(join(folder, "o1.md"), "utf8");
	assert.match(text, /sessions 1, subagents 0, tool calls 1, failed 0/);
	assert.match(text, /tokens: 1000 fresh/);
	assert.ok(!text.includes(QUOTE));
	place.order.sessions = [{ ...session, to: later(20) }];
	rmSync(join(folder, "o1.md"));
	assert.equal(place.run("--digest", folder).status, 0);
	const cut = readFileSync(join(folder, "o1.md"), "utf8");
	assert.match(cut, /CALL Bash .*\n {4}-> no result/);
	assert.ok(!cut.includes(QUOTE), "a result that came after the order");
	place.order.sessions = [session, { harness: "claude", cwd: "/nowhere" }];
	assert.equal(place.run().status, 0);
	assert.equal(place.report().coverage[0].traces, 2);
	assert.equal(place.report().coverage[0].complete, false);
});

test("an improvement is kept with what proves it, and the traces are gone afterwards", (t) => {
	const place = setup(t);
	const { status, stderr } = place.run();
	assert.equal(status, 0, stderr);
	const { improvements, refused, coverage, model } = place.report();
	assert.equal(model, "claude-opus-5-6");
	assert.match(place.read("claude"), /^--model\nclaude-opus-5-6\n--effort\nhigh$/m);
	assert.equal(existsSync(join(place.dir, "codex")), false);
	assert.deepEqual(improvements, [improvement()]);
	assert.deepEqual(refused, []);
	assert.deepEqual(coverage, [{ order: "o1", traces: 2, complete: true, countersComplete: true, repeatedReads: 2, repeatedCalls: 2, failedCalls: 1, harnesses: ["claude"], requestedModels: [], effectiveModels: [] }]);
	assert.equal(place.read("seen"), "o1.md\n");
	assert.match(place.read("asked"), /dismissed: Old idea of <email>/);
	assert.equal(existsSync(place.read("folder").trim()), false);
	assert.deepEqual(readdirSync(join(place.dir, "tmp")), []);
});

test("the same slug may be proposed once per target", (t) => {
	const other = improvement({ target: "web" });
	const place = setup(t, answer(improvement(), other, improvement()));
	place.input.targets.push({ name: "web", about: "the web project" });
	assert.equal(place.run().status, 0);
	const { improvements, refused } = place.report();
	assert.deepEqual(improvements, [improvement(), other]);
	assert.equal(refused.length, 1);
	assert.match(refused[0].why, /twice/);
});

test("what the traces do not say, or an agent could not use, is refused", (t) => {
	const wrong = [
		improvement({ slug: "invented", evidence: [{ order: "o1", quote: "a sentence nobody ever wrote" }] }),
		improvement({ slug: "elsewhere", evidence: [{ order: "o2", quote: QUOTE }] }),
		improvement({ slug: "short", evidence: [{ order: "o1", quote: "npm" }] }),
		improvement({ slug: "place", target: "somewhere" }),
		improvement({ slug: "Not A Slug" }),
		improvement({ slug: "no-request", request: "" }),
		improvement({ slug: "long", title: "x".repeat(121) }),
		improvement({ slug: "one" }),
		improvement({ slug: "one" }),
		improvement({ slug: "two", request: `Look in ${"/home/"}someone/app.` }),
		improvement({ slug: "three" }),
		improvement({ slug: "four" }),
	];
	const place = setup(t, answer(...wrong));
	assert.equal(place.run().status, 0);
	const { improvements, refused } = place.report();
	assert.deepEqual(improvements.map(({ slug }) => slug), ["one", "two", "three"]);
	assert.equal(improvements[1].request, "Look in ~/app.");
	assert.equal(refused.length, 9);
});

test("no improvement is an answer, and another model is asked when the first gives none", (t) => {
	const none = setup(t, answer());
	assert.equal(none.run().status, 0);
	assert.deepEqual(none.report().improvements, []);
	for (const [reply, claude] of [["Nothing.\n\nSTATUS: complete", "exit 0"], [answer(), "exit 1"], ["```json\n{\n```\n\nSTATUS: complete", "exit 0"]]) {
		const place = setup(t, reply, { claude });
		assert.equal(place.run().status, 3);
		assert.match(place.read("codex"), /^gpt-6\.2-sol$/m);
		assert.equal(place.report().status, "failed");
		assert.match(place.report().reason, /claude-opus-5-6: .+; gpt-6\.2-sol: /);
	}
});

test("a trouble mended since is told to the model", (t) => {
	const place = setup(t);
	const repo = join(place.dir, "rules");
	const git = (...args) => assert.equal(spawnSync("git", ["-C", repo, "-c", "user.name=T", "-c", "user.email=t@local", ...args], { env: { ...process.env, ...(args.includes("--date") && { GIT_COMMITTER_DATE: args.at(-1) }) } }).status, 0);
	mkdirSync(repo);
	git("init", "-q");
	for (const [subject, date] of [["old change", "2026-12-28T00:00:00Z"], ["name the fixture", "2026-12-29T07:00:00Z"]]) git("commit", "-q", "--allow-empty", "-m", subject, "--date", date);
	git("update-ref", "refs/remotes/origin/main", "HEAD");
	place.input.targets[0].repo = repo;
	assert.equal(place.run().status, 0);
	assert.match(place.read("asked"), /rules: name the fixture/);
	assert.doesNotMatch(place.read("asked"), /old change/);
});

test("a session it cannot read is said, and a bad input asks nobody", (t) => {
	const place = setup(t);
	place.order.sessions = [{ harness: "codex", cwd: "/nowhere" }];
	place.run();
	assert.equal(place.report().coverage[0].traces, 0);
	assert.equal(place.report().coverage[0].complete, false);
	assert.match(place.report().refused[0].why, /none of its quotes/);
	for (const change of [{ orders: [] }, { targets: [] }, { orders: [{ ...place.order, id: "../x" }] }]) {
		const other = setup(t);
		Object.assign(other.input, change);
		assert.equal(other.run().status, 2);
		assert.equal(existsSync(join(other.dir, "asked")), false);
	}
});

test("measurements use a fixed vocabulary and a qualified decision reaches the next study", (t) => {
	const place = setup(
		t,
		answer(
			improvement({ metric: "score" }),
			improvement({ remedy: "skip" }),
			improvement({ metric: undefined }),
			improvement({ remedy: undefined }),
			improvement({ metric: "rework", remedy: "code" }),
		),
	);
	place.order.outcome = { outcome: "reverted", cause: "execution" };
	place.order.signals = { review: 1, check: 0 };
	place.input.settled.push({
		title: "Earlier regression",
		state: "started",
		stage: "evaluated",
		metric: "rework",
		remedy: "tool",
		verdict: { value: "harmed", finding: "Contact agent@example.org " + "x".repeat(1950), orders: ["prior-id"] },
		reason: null,
		comparison: {
			before: { orders: 2, ids: Array(10).fill("irrelevant".repeat(10)), metrics: { rework: { affected: 1, eligible: 2 } } },
			after: { orders: 4, metrics: { rework: { affected: 3, eligible: 4 }, tests: { affected: 0, eligible: 1 } } },
		},
		report: { status: "regressed", trials: 5, reason: "loss", scores: [{ id: "unused-arm" }] },
	});
	place.input.diagnostics = { metrics: { tests: { eligible: 7, unknown: 3 } } };
	const done = place.run();
	assert.equal(done.status, 0, done.stderr);
	const report = place.report();
	assert.deepEqual(report.improvements, [improvement({ metric: "rework", remedy: "code" })]);
	assert.equal(report.refused.length, 4);
	assert.equal(report.requestedModel, "claude-opus-5-6");
	assert.equal(report.effectiveModel, "claude-opus-5-6");
	assert.equal(report.effort, "high");
	assert.equal(report.runner, "claude");
	const prompt = place.read("asked");
	for (const word of ["harmed", "rework", "eligible", "unknown", "ineffective", "checks", "objection"]) assert.ok(prompt.includes(word), word);
	assert.ok(!prompt.includes("agent@example.org"));
	assert.doesNotMatch(prompt, /prior-id|irrelevant|unused-arm/);
	assert.match(prompt, /"after":\{"orders":4/);
	assert.match(prompt, /"rework":\{"affected":3,"eligible":4/);
	assert.match(prompt, /"tests":\{"affected":0,"eligible":1/);
	assert.match(prompt, /"status":"regressed"/);
	const folder = join(place.dir, "digest");
	mkdirSync(folder);
	assert.equal(place.run("--digest", folder).status, 0);
	const text = place.read("digest/o1.md");
	assert.match(text, /reverted/);
	assert.match(text, /"review":1/);
});

test("a quote is bound to the named order and a truncated quote remains verbatim", (t) => {
	const long = "e".repeat(900);
	const place = setup(
		t,
		answer(
			improvement({ slug: "wrong", evidence: [{ order: "o2", quote: QUOTE }] }),
			improvement({ slug: "long", evidence: [{ order: "o1", quote: long.slice(0, 500) }] }),
		),
	);
	place.order.request = long;
	place.input.orders.push({ ...place.order, id: "o2", sessions: [], request: "Something else" });
	const result = place.run();
	assert.equal(result.status, 0, result.stderr);
	const report = place.report();
	assert.equal(report.refused.length, 1);
	assert.equal(report.improvements[0].evidence[0].quote, long.slice(0, 300));
});

function window(place, harness, events, options = {}) {
	const { cwd } = place.order.sessions[0];
	const home = join(place.dir, `.${harness}`);
	const root = harness === "codex" ? "sessions/2026/12/29" : harness === "pi" ? "sessions/--work--" : "projects/-work";
	const path = join(home, root, harness === "codex" ? "rollout-local.jsonl" : "only.jsonl");
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, lines(...events));
	return { harness, cwd, home, from: AT, to: later(60), files: [path], ...options };
}

function digestOf(place) {
	const folder = mkdtempSync(join(place.dir, "digest-"));
	const run = place.run("--digest", folder);
	assert.equal(run.status, 0, run.stderr);
	return readFileSync(join(folder, "o1.md"), "utf8");
}

test("Claude, Codex and Pi contribute only within their own windows", (t) => {
	const place = setup(t, answer());
	place.order.sessions[0].cwd = "/work";
	const event = (type, payload, n = 1) => ({ type, timestamp: later(n), payload });
	const item = (payload, n) => event("response_item", payload, n);
	const command = (id, n) => [
		item({ type: "function_call", name: "read_file", arguments: id === "first" ? '{"path":"src/x.rs","limit":1}' : '{"limit":1,"path":"src/x.rs"}', call_id: id }, n),
		item({ type: "function_call_output", call_id: id, output: "Process exited with code 1\nFixture unavailable" }, n + 1),
	];
	const message = (role, content, n, more = {}) => ({ type: "message", timestamp: later(n), message: { role, content, ...more } });
	place.order.windows = [
		window(
			place,
			"codex",
			[
				event("session_meta", { cwd: "/work", source: "cli" }, -1),
				item({ type: "message", role: "user", content: [{ type: "input_text", text: "outside the session" }] }, -1),
				event("turn_context", { model: "codex-effective" }),
				...command("first", 2),
				...command("again", 4),
				item({ type: "message", role: "assistant", content: [{ type: "output_text", text: "Codex reply" }] }, 7),
				event("event_msg", { type: "token_count", info: { last_token_usage: { input_tokens: 40, cached_input_tokens: 10, output_tokens: 2 } } }, 8),
			],
			{ requestedModel: "requested-only" },
		),
		window(place, "pi", [
			{ type: "session", cwd: "/work", timestamp: AT },
			message("user", "A Pi prompt", 5),
			message("assistant", [{ type: "toolCall", id: "tool", name: "read", arguments: { path: "src/z.rs" } }], 6, {
				model: "pi-effective",
				usage: { input: 12, output: 4, cacheRead: 2, cacheWrite: 1 },
			}),
			message("toolResult", [{ type: "text", text: "Found the error" }], 7, { toolCallId: "tool", isError: true }),
			message("assistant", "later work", 61),
		]),
		window(place, "claude", [
			{ type: "assistant", cwd: "/work", timestamp: later(4), message: { model: "claude-effective", content: "Claude reply" } },
		]),
	];
	place.order.sessions = [];
	const text = digestOf(place);
	for (const expected of [
		"Codex reply",
		"A Pi prompt",
		"Found the error",
		"Claude reply",
		"Fixture unavailable",
		"43 fresh",
		"12 from cache",
		"6 written",
	])
		assert.ok(text.includes(expected), text);
	for (const omitted of ["outside the session", "later work", place.dir, "rollout-local"]) assert.ok(!text.includes(omitted), omitted);
	assert.equal(place.run().status, 0);
	const [row] = place.report().coverage;
	assert.equal(row.traces, 3);
	assert.equal(row.complete, true);
	assert.equal(row.failedCalls, 3);
	assert.equal(row.repeatedReads, 1);
	assert.equal(row.repeatedCalls, 1);
	assert.deepEqual(row.harnesses, ["claude", "codex", "pi"]);
	assert.deepEqual(row.requestedModels, ["requested-only"]);
	assert.deepEqual(row.effectiveModels, ["claude-effective", "codex-effective", "pi-effective"]);
});

test("model labels retain version tags and context sizes without including paths or addresses", (t) => {
	const place = setup(t, answer());
	place.order.sessions[0].cwd = "/work";
	const reply = (model, n) => ({
		type: "assistant", cwd: "/work", timestamp: later(n), message: { model, content: "ok" },
	});
	place.order.windows = [window(place, "claude", [
		reply("claude-sonnet@20250514", 1),
		reply("sonnet[1m]", 2),
		reply("someone@example.test", 3),
		reply("/home/work/project", 4),
	], { requestedModel: "provider/model[1m]@beta" })];
	const result = place.run();
	assert.equal(result.status, 0, result.stderr);
	const [row] = place.report().coverage;
	assert.deepEqual(row.requestedModels, ["provider/model[1m]@beta"]);
	assert.deepEqual(row.effectiveModels, ["claude-sonnet@20250514", "sonnet[1m]"]);
});

test("ambiguous roots, a shared pane and a mismatched subagent disclose no conversation", (t) => {
	const place = setup(t, answer());
	const { cwd } = place.order.sessions[0];
	const root = join(place.dir, ".claude/projects", cwd.replace(/[^A-Za-z0-9]/g, "-"));
	const event = { type: "user", timestamp: later(1), cwd, message: { content: "someone else's order" } };
	writeFileSync(join(root, "second.jsonl"), lines(event));
	const first = digestOf(place);
	for (const secret of ["someone else's order", "Map the area", QUOTE]) assert.ok(!first.includes(secret));
	rmSync(join(root, "second.jsonl"));
	place.input.orders.push({ ...place.order, id: "o2" });
	assert.ok(!digestOf(place).includes(QUOTE));
	place.input.orders.pop();
	mkdirSync(join(root, "other/subagents"), { recursive: true });
	writeFileSync(join(root, "other/subagents/orphan.jsonl"), lines(event));
	assert.ok(!digestOf(place).includes("someone else's order"));
});

test("windows alone describe an order and take precedence over legacy sessions", (t) => {
	const place = setup(t, answer());
	const { sessions } = place.order;
	sessions[0].cwd = "/work";
	place.order.windows = [window(place, "claude", [
		{ type: "user", timestamp: later(1), cwd: "/work", message: { content: "dedicated window" } },
	])];
	delete place.order.sessions;
	assert.match(digestOf(place), /dedicated window/);
	place.order.windows = [];
	assert.match(digestOf(place), /sessions 0/);
	delete place.order.windows;
	assert.equal(place.run().status, 2);
	place.order.sessions = sessions;
	for (const invalid of [null, {}, [{}]]) {
		place.order.windows = invalid;
		assert.equal(place.run().status, 2);
	}
});

test("missing, oversized, foreign, malformed or linked traces cannot supply evidence", (t) => {
	const place = setup(t, answer());
	place.order.sessions[0].cwd = "/work";
	const sample = window(place, "codex", [
		{ type: "session_meta", payload: { cwd: "/work" } },
		{ type: "response_item", timestamp: AT, payload: { type: "message", role: "user", content: "unrelated notes" } },
	]);
	place.order.windows = [sample];
	place.order.sessions = [];
	const file = sample.files[0];
	const original = readFileSync(file, "utf8");
	for (const flaw of ["wrong", "exec", "invalid", "oversized", "linked", "missing", "invalid window", "unowned"]) {
		rmSync(file, { force: true });
		writeFileSync(file, original);
		if (flaw === "wrong") writeFileSync(file, original.replace("/work", "/elsewhere"));
		if (flaw === "exec") writeFileSync(file, original.replace('"cwd":', '"source":"exec","cwd":'));
		if (flaw === "invalid") writeFileSync(file, original + "broken\n");
		if (flaw === "oversized") truncateSync(file, 17 * 1024 * 1024);
		if (flaw === "linked") {
			rmSync(file);
			writeFileSync(join(place.dir, "other"), original);
			symlinkSync(join(place.dir, "other"), file);
		}
		if (flaw === "missing") rmSync(file);
		if (flaw === "invalid window") sample.from = "not a date";
		if (flaw === "unowned") {
			sample.from = AT;
			sample.files = null;
		}
		assert.ok(!digestOf(place).includes("unrelated notes"), flaw);
	}
	place.order.windows = [];
	place.order.omittedSessions = 1;
	assert.equal(place.run().status, 0);
	assert.equal(place.report().coverage[0].complete, false);
});

test("missing and partial usage cannot look like a measured zero in a study", (t) => {
	const place = setup(t, answer());
	place.order.sessions[0].cwd = "/work";
	place.order.windows = [];
	assert.match(digestOf(place), /token usage unknown/);

	const entry = (usage) => ({ type: "assistant", cwd: "/work", timestamp: later(4), message: { content: "Check the plan", usage } });
	for (const usage of [undefined, {}, { input_tokens: -1, output_tokens: 0 }, { input_tokens: 12 }]) {
		place.order.windows = [window(place, "claude", [entry(usage)])];
		assert.match(digestOf(place), /token usage unknown/);
	}
	place.order.windows = [window(place, "claude", [entry({ input_tokens: 0, output_tokens: 0 })])];
	assert.match(digestOf(place), /tokens: 0 fresh, 0 from cache, 0 written/);
});

test("Claude split cache writes count once and must agree with the aggregate", (t) => {
	const place = setup(t, answer());
	place.order.sessions[0].cwd = "/work";
	const cache_creation = { ephemeral_5m_input_tokens: 2, ephemeral_1h_input_tokens: 3 };
	const sample = (fields) => {
		const usage = { input_tokens: 10, output_tokens: 5, cache_creation, ...fields };
		place.order.windows = [window(place, "claude", [
			{ type: "assistant", cwd: "/work", timestamp: later(4), message: { content: "Done", usage } },
		])];
		return digestOf(place);
	};
	for (const fields of [{}, { cache_creation_input_tokens: 5 }, { cache_creation_input_tokens: 5, cache_creation: undefined }]) {
		assert.match(sample(fields), /tokens: 15 fresh, 0 from cache, 5 written/);
	}
	for (const fields of [
		{ cache_creation_input_tokens: 4 },
		{ cache_creation: { ephemeral_5m_input_tokens: 2 } },
		{ cache_creation: { ...cache_creation, ephemeral_1h_input_tokens: -1 } },
	]) assert.match(sample(fields), /token usage unknown/);
});

test("a study reads only public text and excludes notes from a Codex session", (t) => {
	const place = setup(t, answer());
	place.order.sessions[0].cwd = "/work";
	const item = (role, content, phase) => ({
		type: "response_item",
		timestamp: later(3),
		payload: { type: "message", role, content, phase },
	});
	place.order.windows = [
		window(place, "codex", [
			{ type: "session_meta", timestamp: AT, payload: { cwd: "/work", source: "cli" } },
			item("developer", "non-public instructions"),
			item("assistant", "non-public notes", "analysis"),
			item(
				"assistant",
				[
					{ type: "reasoning", text: "non-public detail" },
					{ type: "output_text", text: "Visible conclusion" },
				],
				"final_answer",
			),
		]),
	];
	const digest = digestOf(place);
	assert.match(digest, /Visible conclusion/);
	assert.doesNotMatch(digest, /non-public/);
});

test("one transcript spanning two disjoint windows cannot stand for two sessions", (t) => {
	const place = setup(t, answer());
	const [session] = place.order.sessions;
	place.order.sessions = [{ ...session, from: AT, to: later(150) }, { ...session, from: later(190), to: later(480) }];
	const digest = digestOf(place);
	assert.match(digest, /sessions 0, subagents 0/);
	assert.match(digest, /full coverage: false/);
	assert.doesNotMatch(digest, /Map the area|Fix it\. Ask/);

	const root = join(place.dir, ".claude/projects", session.cwd.replace(/[^A-Za-z0-9]/g, "-"));
	writeFileSync(join(root, "handover.jsonl"), lines({ type: "user", timestamp: later(460), message: { content: "another session" } }));
	place.order.sessions[0].to = later(420);
	place.order.sessions[1].from = later(440);
	assert.match(digestOf(place), /sessions 2, subagents 1/);
});

test("disjoint orders claiming one transcript both lose the root and its subagents", (t) => {
	const place = setup(t, answer());
	const [session] = place.order.sessions;
	place.order.sessions = [{ ...session, from: AT, to: later(150) }];
	place.input.orders.push({ ...place.order, id: "o2", sessions: [{ ...session, from: later(190), to: later(480) }] });
	for (const orders of [place.input.orders, [...place.input.orders].reverse()]) {
		place.input.orders = orders;
		const folder = mkdtempSync(join(place.dir, "digest-"));
		const run = place.run("--digest", folder);
		assert.equal(run.status, 0, run.stderr);
		for (const id of ["o1", "o2"]) {
			const text = readFileSync(join(folder, id + ".md"), "utf8");
			assert.match(text, /sessions 0, subagents 0/);
			assert.match(text, /full coverage: false/);
			assert.doesNotMatch(text, /Map the area|Fix it\. Ask|Done, 12 tokens/);
		}
	}
});

test("legacy repeated sessions of one order can share a window but not another order's traces", (t) => {
	const place = setup(t, answer());
	const [session] = place.order.sessions;
	const { cwd } = session;
	const root = join(place.dir, ".claude/projects", cwd.replace(/[^A-Za-z0-9]/g, "-"));
	const pane = { ...session, from: AT, to: later(500) };
	place.order.sessions = [pane, { ...pane }];
	const reply = { type: "user", timestamp: later(450), cwd, message: { content: "return after handover" } };
	writeFileSync(join(root, "handover.jsonl"), lines(reply));
	const text = digestOf(place);
	assert.match(text, /sessions 2, subagents 1/);
	assert.match(text, /return after handover/);
	assert.equal((text.match(/Map the area/g) ?? []).length, 1);
	place.input.orders.push({ ...place.order, id: "o2", sessions: [{ ...pane }] });
	assert.doesNotMatch(digestOf(place), /return after handover|Map the area/);
	place.input.orders.pop();
	writeFileSync(join(root, "handover.jsonl"), lines({ ...reply, timestamp: later(35) }));
	assert.doesNotMatch(digestOf(place), /return after handover|Map the area/);
});

test("Codex only uses directory changes that can affect the selected window", (t) => {
	const place = setup(t, answer());
	place.order.sessions[0].cwd = "/work";
	const meta = { type: "session_meta", timestamp: AT, payload: { cwd: "/work", source: "cli" } };
	const context = (n, cwd) => ({ type: "turn_context", timestamp: later(n), payload: { cwd } });
	const message = (n, content) => ({ type: "response_item", timestamp: later(n), payload: { type: "message", role: "user", content } });
	const read = (...events) => {
		place.order.windows = [window(place, "codex", [meta, ...events], { from: later(10), to: later(20) })];
		return digestOf(place);
	};
	const own = message(15, "known earlier work");
	const after = context(21, "/elsewhere");
	const text = read(context(1, "/elsewhere"), context(8, "/work"), own, after, message(22, "later unrelated work"));
	assert.match(text, /known earlier work/);
	assert.match(text, /full coverage: true/);
	assert.doesNotMatch(text, /later unrelated work/);
	for (const n of [9, 10, 14]) {
		assert.doesNotMatch(read(context(n, "/elsewhere"), own), /known earlier work/);
	}
	assert.doesNotMatch(read(own, context(20, "/elsewhere"), message(20, "other work")), /other work/);
	assert.doesNotMatch(read({ ...after, timestamp: "invalid" }, own), /known earlier work/);
	assert.doesNotMatch(read(own, { ...meta, timestamp: later(40) }), /known earlier work/);
});

test("a Claude directory change leaves attributable messages visible with partial coverage", (t) => {
	const place = setup(t, answer());
	place.order.sessions[0].cwd = "/work";
	const message = (cwd, content, n) => ({ type: "user", timestamp: later(n), cwd, message: { content } });
	place.order.windows = [window(place, "claude", [
		message("/work", "first in the order", 1),
		message("/work/subfolder", "uncertain message", 2),
		message("/work", "after the change", 3),
	])];
	const text = digestOf(place);
	assert.match(text, /first in the order/);
	assert.match(text, /after the change/);
	assert.doesNotMatch(text, /uncertain message/);
	assert.equal(place.run().status, 0);
	assert.equal(place.report().coverage[0].complete, false);
	place.order.windows = [window(place, "claude", [
		message("/elsewhere", "not the same root", 1),
		message("/work", "only visiting", 2),
	])];
	assert.doesNotMatch(digestOf(place), /only visiting|not the same root/);
});

test("Codex exit codes in text and structured tool outputs count once per call", (t) => {
	const place = setup(t, answer());
	place.order.sessions[0].cwd = "/work";
	const item = (payload, n) => ({ type: "response_item", timestamp: later(n), payload });
	const results = [
		"Exit code: 2\nWall time: 0.1 seconds\nOutput:\nfailed check",
		JSON.stringify({ output: "failed build", metadata: { exit_code: 3 } }),
		{ output: "bad test", metadata: { exit_code: 1 } },
		"Process exited with code 0\nOutput:\nExit code: 2",
		JSON.stringify({ output: "Exit code: 1", metadata: { exit_code: 0 } }),
		"Exit code: 0\nOutput:\nok",
	];
	const events = results.flatMap((output, i) => [
		item({ type: "function_call", name: "shell", arguments: "{}", call_id: String(i) }, 2 * i + 1),
		item({ type: "function_call_output", output, call_id: String(i) }, 2 * i + 2),
	]);
	place.order.windows = [window(place, "codex", [
		{ type: "session_meta", timestamp: AT, payload: { cwd: "/work", source: "cli" } },
		...events,
	])];
	assert.equal(place.run().status, 0);
	const [row] = place.report().coverage;
	assert.equal(row.traces, 1);
	assert.equal(row.complete, true);
	assert.equal(row.failedCalls, 3);
	assert.equal(row.repeatedCalls, results.length - 1);
	assert.equal(row.repeatedReads, null);
});

test("repetition requires the same arguments in a single trace without intervening changes", async () => {
	const { counts } = await import("../scripts/lib/factory-events.mjs");
	const call = (name, input, file) => ({ kind: "call", name, input: JSON.stringify(input), file });
	const read = (offset) => call("Read", { file_path: "a.rs", offset, limit: 50 }, "a.rs");
	const shell = call("shell", { command: "sed -n 1,80p a.rs" });
	const edit = call("Edit", { file_path: "a.rs" });
	const measure = (...steps) => counts(steps.map((part) => ({ steps: part, models: [] })), steps.flat());
	assert.equal(measure([shell, shell]).repeatedReads, null);
	assert.equal(measure([shell, shell]).repeatedCalls, 1);
	assert.equal(measure([read(1), shell, read(1)]).repeatedReads, 0);
	assert.equal(measure([read(1), read(51), shell]).repeatedReads, 0);
	assert.equal(measure([read(1), read(1), shell]).repeatedReads, 1);
	assert.equal(measure([shell], [shell]).repeatedCalls, 0);
	assert.equal(measure([read(1), read(51)]).repeatedReads, 0);
	assert.equal(measure([read(1), read(1)]).repeatedReads, 1);
	assert.equal(measure([read(1), edit, read(1)]).repeatedReads, 0);
	assert.equal(measure([shell, edit, shell]).repeatedCalls, 0);
	assert.equal(measure([read(1)], [read(1)]).repeatedReads, 0);
	assert.equal(measure([read(1)], [read(1)]).repeatedCalls, 0);
	assert.equal(measure([]).repeatedCalls, null);
	assert.equal(measure([]).failedCalls, null);
	assert.equal(measure([]).repeatedReads, null);
});

test("clipping a long digest does not discard complete call counts", (t) => {
	const place = setup(t, answer());
	place.order.sessions[0].cwd = "/work";
	const messages = Array.from({ length: 950 }, () => ({
		type: "assistant", cwd: "/work", timestamp: later(4), message: { content: "x".repeat(750) },
	}));
	place.order.windows = [window(place, "claude", [
		...messages,
		{ type: "assistant", timestamp: later(10), message: { content: [{ type: "tool_use", id: "last", name: "Read", input: { file_path: "a.rs" } }] } },
		{ type: "user", timestamp: later(11), message: { content: [{ type: "tool_result", tool_use_id: "last", is_error: true, content: "file missing" }] } },
	])];
	assert.match(digestOf(place), /the rest is left out/);
	assert.equal(place.run().status, 0);
	const [row] = place.report().coverage;
	assert.equal(row.complete, false);
	assert.equal(row.countersComplete, true);
	assert.equal(row.failedCalls, 1);
	assert.equal(row.repeatedReads, 0);
});

test("the study sees qualified edited work and decisions beyond the local twenty", (t) => {
	const place = setup(t, answer());
	place.input.settled = Array.from({ length: 20 }, (_, i) => ({ title: "Local " + i, state: "dismissed", reason: "costly" }));
	place.input.settled.push({
		title: "Shared remedy", state: "started", stage: "evaluated", target: "rules", edited: true,
		comparison: { provenance: { rules: { distinct: 2, unknown: 0 }, model: { distinct: 1, unknown: 1 } } },
		verdict: { value: "harmed", finding: "Tests took longer", orders: ["prior"] },
	});
	const done = place.run();
	assert.equal(done.status, 0, done.stderr);
	const row = place.read("asked").split("\n").find((line) => line.includes("Shared remedy"));
	assert.ok(row, "missing decision on the shared workflow");
	assert.match(row, /"edited":true/);
	assert.match(row, /"varies":\["rules"\]/);
	assert.match(row, /"value":"harmed"/);
});

test("interleaved sessions keep independent runs of consecutive calls", async () => {
	const { counts } = await import("../scripts/lib/factory-events.mjs");
	const call = (at, name = "shell") => ({ kind: "call", name, at, input: "a.rs", file: name === "Read" ? "a.rs" : undefined });
	const repeats = (...parts) => counts(parts.map(steps => ({ steps, models: [] })), parts.flat()).repeatedCalls;
	assert.equal(repeats([call(1), call(3)], [call(2, "Read")]), 1);
	assert.equal(repeats([call(1), call(3)], [call(2), call(4)]), 2);
	assert.equal(repeats([call(1), call(2, "Read"), call(4)], [call(3)]), 0);
	assert.equal(repeats([call(1), call(3, "Edit")], [call(2)]), 0);
	assert.equal(repeats([call(1, "Read"), call(3, "Read")], [call(2, "Edit")]), 0);
});

test("a possible change in a sibling trace separates reads, not their eligibility", async () => {
	const { counts } = await import("../scripts/lib/factory-events.mjs");
	const call = (at, name) => ({ kind: "call", name, at, input: "a.rs", file: name === "Read" ? "a.rs" : undefined });
	const main = { steps: [call(2, "Read"), call(10, "Read")], models: [] };
	const measure = (...steps) => counts([main, { steps, models: [] }], main.steps.concat(steps));
	assert.equal(measure(call(5, "Edit")).repeatedReads, 0);
	assert.equal(measure(call(5, "Write")).repeatedCalls, 0);
	assert.equal(measure(call(5, "shell")).repeatedReads, 0);
	assert.equal(measure(call(5, "Read")).repeatedReads, 1);
	assert.equal(measure(call(12, "Edit")).repeatedReads, 1);
	assert.equal(measure({ ...call(1, "Edit"), ms: 4 }).repeatedReads, 0);
});

test("overlapping Codex parent and subagent files without a verified link leave coverage unknown", (t) => {
	const place = setup(t, answer());
	place.order.sessions[0].cwd = "/work";
	const trace = (source, text) => [
		{ type: "session_meta", timestamp: AT, payload: { cwd: "/work", source } },
		{ type: "response_item", timestamp: later(4), payload: { type: "message", role: "user", content: text } },
	];
	const session = window(place, "codex", trace("cli", "Parent work"));
	const child = join(dirname(session.files[0]), "rollout-child.jsonl");
	writeFileSync(child, lines(...trace({ subagent: { thread_spawn: { parent_thread_id: "ambiguous" } } }, "Other work")));
	session.files.push(child);
	place.order.windows = [session];
	place.order.sessions = [];
	assert.doesNotMatch(digestOf(place), /Parent work|Other work/);
	assert.equal(place.run().status, 0);
	const [row] = place.report().coverage;
	assert.equal(row.traces, 0);
	assert.equal(row.countersComplete, false);
});
