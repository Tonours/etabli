import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import register, { isQwenModel, shouldRouteToSotaHybrid } from "../qwen4-hybrid-router.ts";

function initRepo(dir: string, remoteUrl = "git@github.com:Tonours/personal-repo.git") {
	mkdirSync(dir, { recursive: true });
	spawnSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
	spawnSync("git", ["remote", "add", "origin", remoteUrl], { cwd: dir });
}

function makeHarness() {
	const handlers = new Map<string, (...args: any[]) => any>();
	const entries: Array<{ type: string; data: any }> = [];
	const messages: Array<{ msg: any; opts: any }> = [];
	const notices: string[] = [];
	const fakePi = {
		on(ev: string, fn: (...args: any[]) => any) {
			handlers.set(ev, fn);
			return () => {};
		},
		appendEntry(type: string, data: unknown) {
			entries.push({ type, data });
		},
		sendMessage(msg: unknown, opts: unknown) {
			messages.push({ msg, opts });
		},
	};
	register(fakePi as any);
	return { handlers, entries, messages, notices };
}

describe("qwen4-hybrid-router", () => {
	const tmp = mkdtempSync(join(tmpdir(), "q4-hr-"));
	const personalRepo = join(tmp, "personal");
	const workRepo = join(tmp, "work");
	const fakeHome = join(tmp, "home");
	mkdirSync(join(fakeHome, ".config/etabli"), { recursive: true });
	writeFileSync(join(fakeHome, ".config/etabli/work-orgs"), "acme-work\n", "utf8");
	initRepo(personalRepo);
	initRepo(workRepo, "git@github.com:acme-work/service.git");

	const qwenModel = { provider: "basalt-local", id: "qwen4-35b-a3b-abliterated" };
	const glmModel = { provider: "zai", id: "glm-5.4" };

	test("isQwenModel matches qwen ids and basalt-local provider only", () => {
		expect(isQwenModel(qwenModel)).toBe(true);
		expect(isQwenModel({ provider: "other", id: "qwen4-local" })).toBe(true);
		expect(isQwenModel(glmModel)).toBe(false);
		expect(isQwenModel(undefined)).toBe(false);
	});

	test("routes /plan-implement, /plan-loop, /review, /adversary on Qwen when hybrid/qwen/sota keyword is mentioned", () => {
		for (const [text, expectedMode] of [
			["/plan-implement build vigie avec qwen", "plan-implement"],
			["/skill:plan-loop refonte hybrid du poller", "plan-loop"],
			["/review vérifie le diff hybride", "review"],
			["/adversary challenge ce plan sota", "adversary"],
		] as const) {
			const dec = shouldRouteToSotaHybrid({
				model: qwenModel,
				text,
				cwd: personalRepo,
				env: {},
				homeDir: fakeHome,
			});
			expect(dec).toEqual({ route: true, mode: expectedMode, reason: "matched" });
		}
	});

	test("blocks work-org even with inherited personal GIT_DIR and does not hijack non-matching inputs", () => {
		expect(
			shouldRouteToSotaHybrid({
				model: qwenModel,
				text: "/plan-implement build with qwen",
				cwd: workRepo,
				env: { GIT_DIR: join(personalRepo, ".git") },
				homeDir: fakeHome,
			}).reason,
		).toBe("work_org_disabled");

		expect(
			shouldRouteToSotaHybrid({
				model: qwenModel,
				text: "/plan-implement fix typo in readme",
				cwd: personalRepo,
				env: {},
				homeDir: fakeHome,
			}).reason,
		).toBe("no_hybrid_keyword");

		expect(
			shouldRouteToSotaHybrid({
				model: qwenModel,
				text: "scout this codebase with qwen4",
				cwd: personalRepo,
				env: {},
				homeDir: fakeHome,
			}).reason,
		).toBe("not_routed_workflow");

		expect(
			shouldRouteToSotaHybrid({
				model: glmModel,
				text: "/plan-implement build with qwen",
				cwd: personalRepo,
				env: {},
				homeDir: fakeHome,
			}).reason,
		).toBe("not_qwen_model");

		expect(
			shouldRouteToSotaHybrid({
				model: qwenModel,
				text: "/plan-implement build with qwen",
				cwd: personalRepo,
				env: { PI_HYBRID_ROUTER: "0" },
				homeDir: fakeHome,
			}).reason,
		).toBe("opt_out");
	});

	test("dispatches large 150KB prompt via stdin without E2BIG and returns handled", async () => {
		const fakeDispatcher = join(tmp, "fake-dispatch-stdin.mjs");
		writeFileSync(
			fakeDispatcher,
			`#!/usr/bin/env node
import { readFileSync } from "node:fs";
const p = readFileSync(0, "utf8");
console.log(JSON.stringify({
  runner: "claude",
  model: "claude-opus-5-5",
  effort: "high",
  exitCode: 0,
  stdout: "SOTA_OK_BYTES=" + p.length,
  stderr: "",
}));
`,
			"utf8",
		);
		chmodSync(fakeDispatcher, 0o755);

		const { handlers, entries, messages, notices } = makeHarness();
		const prevBin = process.env.ETABLI_HYBRID_DISPATCH_BIN;
		const prevHome = process.env.HOME;
		process.env.ETABLI_HYBRID_DISPATCH_BIN = fakeDispatcher;
		process.env.HOME = fakeHome;
		try {
			const inputFn = handlers.get("input")!;
			const bigText = "/plan-implement build vigie avec qwen " + "z".repeat(150000);
			const res = await inputFn(
				{ type: "input", text: bigText, source: "interactive" },
				{ cwd: personalRepo, model: qwenModel, ui: { notify: (m: string) => notices.push(m) } },
			);
			expect(res).toEqual({ action: "handled" });
			expect(entries[0].data.ok).toBe(true);
			expect(messages[0].msg.content).toContain("SOTA_OK_BYTES=150038");
		} finally {
			if (prevBin === undefined) delete process.env.ETABLI_HYBRID_DISPATCH_BIN;
			else process.env.ETABLI_HYBRID_DISPATCH_BIN = prevBin;
			if (prevHome === undefined) delete process.env.HOME;
			else process.env.HOME = prevHome;
		}
	});

	test("fails closed (returns handled, NEVER continue to Qwen) on invalid dispatcher override, invalid JSON, or attached images", async () => {
		const prevBin = process.env.ETABLI_HYBRID_DISPATCH_BIN;
		const prevHome = process.env.HOME;
		process.env.HOME = fakeHome;
		try {
			// 1. Attached images refused cleanly
			const hImg = makeHarness();
			const rImg = await hImg.handlers.get("input")!(
				{
					type: "input",
					text: "/review screenshot hybrid",
					images: [{ type: "image", data: "abc", mimeType: "image/png" }],
					source: "interactive",
				},
				{ cwd: personalRepo, model: qwenModel, ui: { notify: () => {} } },
			);
			expect(rImg).toEqual({ action: "handled" });
			expect(hImg.entries[0].data.ok).toBe(false);
			expect(hImg.messages[0].msg.content).toContain("attached image");

			// 2. Relative/invalid dispatcher override returns handled (blocked), NOT continue
			process.env.ETABLI_HYBRID_DISPATCH_BIN = "./relative-bad-bin";
			const hRel = makeHarness();
			const rRel = await hRel.handlers.get("input")!(
				{ type: "input", text: "/plan-implement fix hybrid", source: "interactive" },
				{ cwd: personalRepo, model: qwenModel, ui: { notify: () => {} } },
			);
			expect(rRel).toEqual({ action: "handled" });
			expect(hRel.entries[0].data.ok).toBe(false);
			expect(hRel.messages[0].msg.content).toContain("absolute path");

			// 3. Invalid JSON with exit 0 must be marked ok: false!
			const fakeBadJson = join(tmp, "fake-bad-json.mjs");
			writeFileSync(fakeBadJson, "#!/usr/bin/env node\nconsole.log('{truncated');\n", "utf8");
			chmodSync(fakeBadJson, 0o755);
			process.env.ETABLI_HYBRID_DISPATCH_BIN = fakeBadJson;
			const hBad = makeHarness();
			const rBad = await hBad.handlers.get("input")!(
				{ type: "input", text: "/plan-loop check sota", source: "interactive" },
				{ cwd: personalRepo, model: qwenModel, ui: { notify: () => {} } },
			);
			expect(rBad).toEqual({ action: "handled" });
			expect(hBad.entries[0].data.ok).toBe(false);
			expect(hBad.messages[0].msg.content).toContain("invalid JSON");

			// 4. Schema-invalid or timedOut:true JSON with exit 0 must be marked ok: false!
			const fakeBadSchema = join(tmp, "fake-bad-schema.mjs");
			writeFileSync(
				fakeBadSchema,
				`#!/usr/bin/env node\nconsole.log(JSON.stringify({ exitCode: 0, stdout: false, stderr: "", timedOut: true }));\n`,
				"utf8",
			);
			chmodSync(fakeBadSchema, 0o755);
			process.env.ETABLI_HYBRID_DISPATCH_BIN = fakeBadSchema;
			const hSchema = makeHarness();
			const rSchema = await hSchema.handlers.get("input")!(
				{ type: "input", text: "/plan-loop check sota", source: "interactive" },
				{ cwd: personalRepo, model: qwenModel, ui: { notify: () => {} } },
			);
			expect(rSchema).toEqual({ action: "handled" });
			expect(hSchema.entries[0].data.ok).toBe(false);

			// 5. appendEntry throwing after match MUST still return handled (NEVER continue to Qwen)
			const handlersThrow = new Map<string, (...args: any[]) => any>();
			const msgsThrow: any[] = [];
			register({
				on(ev: string, fn: (...args: any[]) => any) {
					handlersThrow.set(ev, fn);
					return () => {};
				},
				appendEntry() {
					throw new Error("disk full");
				},
				sendMessage(m: unknown) {
					msgsThrow.push(m);
				},
			} as any);
			const rThrow = await handlersThrow.get("input")!(
				{ type: "input", text: "/plan-implement fix hybrid", source: "interactive" },
				{ cwd: personalRepo, model: qwenModel, ui: { notify: () => {} } },
			);
			expect(rThrow).toEqual({ action: "handled" });
			expect(msgsThrow.length).toBe(1);

			// 6. Non-existent cwd fails closed as work_org_disabled
			expect(
				shouldRouteToSotaHybrid({
					model: qwenModel,
					text: "/plan-implement fix hybrid",
					cwd: join(tmp, "does-not-exist-dir"),
					env: {},
					homeDir: fakeHome,
				}).reason,
			).toBe("work_org_disabled");
		} finally {
			if (prevBin === undefined) delete process.env.ETABLI_HYBRID_DISPATCH_BIN;
			else process.env.ETABLI_HYBRID_DISPATCH_BIN = prevBin;
			if (prevHome === undefined) delete process.env.HOME;
			else process.env.HOME = prevHome;
		}
	});

	test("blocks concurrent second dispatch and suppresses late publish after session_shutdown", async () => {
		const fakeSlow = join(tmp, "fake-slow.mjs");
		writeFileSync(
			fakeSlow,
			`#!/usr/bin/env node
setTimeout(() => {
  console.log(JSON.stringify({ runner: "claude", model: "claude-opus-5-5", effort: "high", exitCode: 0, stdout: "LATE", stderr: "" }));
}, 5000);
`,
			"utf8",
		);
		chmodSync(fakeSlow, 0o755);

		const prevBin = process.env.ETABLI_HYBRID_DISPATCH_BIN;
		const prevHome = process.env.HOME;
		process.env.ETABLI_HYBRID_DISPATCH_BIN = fakeSlow;
		process.env.HOME = fakeHome;
		try {
			const h = makeHarness();
			const inputFn = h.handlers.get("input")!;
			const shutdownFn = h.handlers.get("session_shutdown")!;

			const p1 = inputFn(
				{ type: "input", text: "/plan-implement task1 qwen", source: "interactive" },
				{ cwd: personalRepo, model: qwenModel, ui: { notify: () => {} } },
			);
			await new Promise((r) => setTimeout(r, 60));

			// Second concurrent call is cleanly blocked
			const r2 = await inputFn(
				{ type: "input", text: "/plan-implement task2 qwen", source: "interactive" },
				{ cwd: personalRepo, model: qwenModel, ui: { notify: () => {} } },
			);
			expect(r2).toEqual({ action: "handled" });
			expect(h.messages[0].msg.content).toContain("already running");

			// Immediate session_shutdown kills active child and suppresses any late publish!
			shutdownFn();
			await p1;
			expect(h.messages.length).toBe(1);
		} finally {
			if (prevBin === undefined) delete process.env.ETABLI_HYBRID_DISPATCH_BIN;
			else process.env.ETABLI_HYBRID_DISPATCH_BIN = prevBin;
			if (prevHome === undefined) delete process.env.HOME;
			else process.env.HOME = prevHome;
			rmSync(tmp, { recursive: true, force: true });
		}
	});
});
