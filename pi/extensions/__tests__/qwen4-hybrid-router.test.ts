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

describe("qwen4-hybrid-router decision matrix", () => {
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

	test("does NOT hijack when keyword is absent, workflow is scout/normal chat, model is non-Qwen, work-org, or opted out", () => {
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
				cwd: workRepo,
				env: {},
				homeDir: fakeHome,
			}).reason,
		).toBe("work_org_disabled");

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

	test("input handler dispatches to hybrid-sota-dispatch and returns handled without invoking Qwen", async () => {
		const fakeDispatcher = join(tmp, "fake-dispatch.mjs");
		writeFileSync(
			fakeDispatcher,
			`#!/usr/bin/env node
console.log(JSON.stringify({
  runner: "claude",
  model: "claude-opus-5-5",
  effort: "high",
  exitCode: 0,
  stdout: "SOTA_HYBRID_RESULT_OK",
  stderr: "",
}));
`,
			"utf8",
		);
		chmodSync(fakeDispatcher, 0o755);

		const handlers = new Map<string, (...args: any[]) => any>();
		const entries: Array<{ type: string; data: unknown }> = [];
		const messages: Array<{ msg: unknown; opts: unknown }> = [];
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

		const prevBin = process.env.ETABLI_HYBRID_DISPATCH_BIN;
		const prevHome = process.env.HOME;
		process.env.ETABLI_HYBRID_DISPATCH_BIN = fakeDispatcher;
		process.env.HOME = fakeHome;
		try {
			register(fakePi as any);
			const inputFn = handlers.get("input");
			expect(inputFn).toBeDefined();

			const res = await inputFn!(
				{ type: "input", text: "/plan-implement build vigie avec qwen", source: "interactive" },
				{
					cwd: personalRepo,
					model: qwenModel,
					ui: { notify: (m: string) => notices.push(m) },
				},
			);

			expect(res).toEqual({ action: "handled" });
			expect(notices.length).toBe(1);
			expect(entries.length).toBe(1);
			expect(entries[0].type).toBe("qwen4-hybrid-route");
			expect(messages.length).toBe(1);
			expect((messages[0].msg as any).content).toContain("claude/claude-opus-5-5 (high)");
			expect((messages[0].msg as any).content).toContain("SOTA_HYBRID_RESULT_OK");
			expect(messages[0].opts).toEqual({ triggerTurn: false });
		} finally {
			if (prevBin === undefined) delete process.env.ETABLI_HYBRID_DISPATCH_BIN;
			else process.env.ETABLI_HYBRID_DISPATCH_BIN = prevBin;
			if (prevHome === undefined) delete process.env.HOME;
			else process.env.HOME = prevHome;
			rmSync(tmp, { recursive: true, force: true });
		}
	});
});
