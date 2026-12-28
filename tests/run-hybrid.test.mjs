import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "../scripts/run-hybrid");

test("--help prints usage", () => {
	const res = spawnSync(process.execPath, [SCRIPT, "--help"], { encoding: "utf8" });
	assert.equal(res.status, 0);
	assert.match(res.stdout, /^Usage: run-hybrid /);
});

test("--dry-run resolves opposite-family adversary and defaults cleanly", () => {
	const res1 = spawnSync(process.execPath, [SCRIPT, "--dry-run", "Build demo app"], { encoding: "utf8" });
	assert.equal(res1.status, 0, res1.stderr);
	const out1 = JSON.parse(res1.stdout);
	assert.equal(out1.config.planner.runner, "claude");
	assert.equal(out1.config.planner.model, "opus");
	assert.equal(out1.config.plannerFallback.runner, "codex");
	assert.equal(out1.config.plannerFallback.model, "gpt-6.3-astra");
	assert.equal(out1.config.adversary.runner, "codex");
	assert.equal(out1.config.adversary.model, "gpt-6.3-astra");
	assert.equal(out1.config.implementer, "basalt-local/muse-glimmer-1.5");
	assert.equal(out1.config.implementerFamily, "meta");
	assert.equal(out1.config.localThinking, "xhigh");
	assert.equal(out1.config.qwenTimeout, 480);
	assert.equal(out1.config.visualReviewer.runner, "claude");
	assert.equal(out1.config.visualReviewer.model, "opus");
	assert.equal(out1.config.codeReviewer.runner, "claude");
	assert.equal(out1.config.codeReviewer.model, "opus");
	assert.equal(out1.config.escalate.runner, "claude");
	assert.equal(out1.config.escalate.model, "sonnet");
	assert.equal(out1.config.archive, true);
	assert.equal(out1.config.effort, "high");

	const res2 = spawnSync(process.execPath, [SCRIPT, "--dry-run", "--planner", "codex:gpt-6.3-astra", "--implementer", "qwen4", "Build demo app"], { encoding: "utf8" });
	assert.equal(res2.status, 0, res2.stderr);
	const out2 = JSON.parse(res2.stdout);
	assert.equal(out2.config.planner.runner, "codex");
	assert.equal(out2.config.planner.model, "gpt-6.3-astra");
	assert.equal(out2.config.plannerFallback.runner, "claude");
	assert.equal(out2.config.plannerFallback.model, "opus");
	assert.equal(out2.config.adversary.runner, "claude");
	assert.equal(out2.config.adversary.model, "opus");
	assert.equal(out2.config.implementer, "basalt-local/qwen4-35b-a3b-abliterated");
	assert.equal(out2.config.implementerFamily, "qwen");
	assert.equal(out2.config.localThinking, "low");

	const res3 = spawnSync(process.execPath, [SCRIPT, "--dry-run", "--implementer", "nano", "--switch-local", "Build demo app"], { encoding: "utf8" });
	assert.equal(res3.status, 0, res3.stderr);
	const out3 = JSON.parse(res3.stdout);
	assert.equal(out3.config.implementer, "basalt-nano/mistral-5-nano");
	assert.equal(out3.config.implementerFamily, "mistral");
	assert.equal(out3.config.localThinking, "low");
	assert.equal(out3.config.switchLocal, "nano");

	const res4 = spawnSync(process.execPath, [SCRIPT, "--dry-run", "--local-thinking", "low", "Build demo app"], { encoding: "utf8" });
	assert.equal(res4.status, 0, res4.stderr);
	assert.equal(JSON.parse(res4.stdout).config.localThinking, "low");
});

test("refuses missing task and --from-plan without PLAN.md", (t) => {
	const dir = mkdtempSync(join(tmpdir(), "etabli-hybrid-test-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));

	const noTask = spawnSync(process.execPath, [SCRIPT], { cwd: dir, encoding: "utf8" });
	assert.equal(noTask.status, 2);
	assert.match(noTask.stderr, /provide a task prompt/);

	const noPlan = spawnSync(process.execPath, [SCRIPT, "--from-plan"], { cwd: dir, encoding: "utf8" });
	assert.equal(noPlan.status, 2);
	assert.match(noPlan.stderr, /requires PLAN\.md/);

	writeFileSync(join(dir, "PLAN.md"), "# Demo\n- Status: READY\n");
	const withPlan = spawnSync(process.execPath, [SCRIPT, "--from-plan", "--dry-run"], { cwd: dir, encoding: "utf8" });
	assert.equal(withPlan.status, 0, withPlan.stderr);
	assert.equal(JSON.parse(withPlan.stdout).config.fromPlan, true);
});
