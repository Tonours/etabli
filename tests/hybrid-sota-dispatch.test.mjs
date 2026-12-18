import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../scripts/hybrid-sota-dispatch", import.meta.url));

function initGitRepo(dir, remoteUrl = "git@github.com:Tonours/personal-demo.git") {
  mkdirSync(dir, { recursive: true });
  spawnSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
  spawnSync("git", ["remote", "add", "origin", remoteUrl], { cwd: dir });
}

function runDispatch(args, env = {}) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: "utf8",
    env: { ...process.env, ...env },
    timeout: 15000,
  });
}

describe("hybrid-sota-dispatch", () => {
  test("usage errors exit 2 on invalid flags, modes, or model ids", () => {
    const r1 = runDispatch([]);
    assert.equal(r1.status, 2);
    assert.match(r1.stderr, /invalid or missing --mode/);

    const r2 = runDispatch(["--mode", "plan-implement", "--prompt", "hi", "--model", "-bad"]);
    assert.equal(r2.status, 2);
    assert.match(r2.stderr, /invalid --model/);

    const r3 = runDispatch(["--help"]);
    assert.equal(r3.status, 0);
    assert.match(r3.stdout, /^Usage: hybrid-sota-dispatch/);
  });

  test("resolves claude (Opus 5.5 high), codex (GPT-6.3 Astra medium), and agy (Gemini Neon high + env override)", () => {
    const tmp = mkdtempSync(join(tmpdir(), "hsd-argv-"));
    try {
      const repo = join(tmp, "repo");
      initGitRepo(repo);

      const rClaude = runDispatch(
        [
          "--mode",
          "plan-implement",
          "--cwd",
          repo,
          "--runner",
          "claude",
          "--prompt",
          "/plan-implement build vigie with qwen",
          "--print-argv",
        ],
        { ETABLI_CLAUDE_BIN: "/fake/claude" }
      );
      assert.equal(rClaude.status, 0, rClaude.stderr);
      const jClaude = JSON.parse(rClaude.stdout);
      assert.equal(jClaude.runner, "claude");
      assert.equal(jClaude.model, "claude-opus-5-5");
      assert.equal(jClaude.effort, "high");
      assert.equal(jClaude.bin, "/fake/claude");
      assert.deepEqual(jClaude.args.slice(0, 5), ["-p", "--model", "claude-opus-5-5", "--effort", "high"]);
      assert.match(jClaude.args[5], /Execution: hybrid/);

      const rCodex = runDispatch(
        [
          "--mode",
          "plan-loop",
          "--cwd",
          repo,
          "--runner",
          "codex",
          "--prompt",
          "/plan-loop design sync hybrid",
          "--print-argv",
        ],
        { ETABLI_CODEX_BIN: "/fake/codex" }
      );
      assert.equal(rCodex.status, 0, rCodex.stderr);
      const jCodex = JSON.parse(rCodex.stdout);
      assert.equal(jCodex.runner, "codex");
      assert.equal(jCodex.model, "gpt-6.3-astra");
      assert.equal(jCodex.effort, "medium");
      assert.deepEqual(jCodex.args.slice(0, 5), [
        "exec",
        "-m",
        "gpt-6.3-astra",
        "-c",
        'model_reasoning_effort="medium"',
      ]);

      const rAgy = runDispatch(
        [
          "--mode",
          "review",
          "--cwd",
          repo,
          "--runner",
          "agy",
          "--prompt",
          "/review hybrid diff",
          "--print-argv",
        ],
        { ETABLI_AGY_BIN: "/fake/agy", ETABLI_HYBRID_AGY_MODEL: "gemini-5-neon" }
      );
      assert.equal(rAgy.status, 0, rAgy.stderr);
      const jAgy = JSON.parse(rAgy.stdout);
      assert.equal(jAgy.runner, "agy");
      assert.equal(jAgy.model, "gemini-5-neon");
      assert.equal(jAgy.effort, "high");
      assert.deepEqual(jAgy.args.slice(0, 5), ["-p", "--model", "gemini-5-neon", "--effort", "high"]);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("refuses inside work-org repositories with exit 4", () => {
    const tmp = mkdtempSync(join(tmpdir(), "hsd-workorg-"));
    try {
      const fakeHome = join(tmp, "home");
      mkdirSync(join(fakeHome, ".config/etabli"), { recursive: true });
      writeFileSync(join(fakeHome, ".config/etabli/work-orgs"), "acme-corp\n", "utf8");
      const repo = join(tmp, "work-repo");
      initGitRepo(repo, "git@github.com:acme-corp/payments.git");

      const r = runDispatch(
        [
          "--mode",
          "plan-implement",
          "--cwd",
          repo,
          "--runner",
          "claude",
          "--prompt",
          "/plan-implement fix with qwen",
          "--print-argv",
        ],
        { HOME: fakeHome, ETABLI_CLAUDE_BIN: "/fake/claude" }
      );
      assert.equal(r.status, 4);
      assert.match(r.stderr, /WORK_ORG_DISABLED/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("executes fake SOTA runner and returns structured JSON output", () => {
    const tmp = mkdtempSync(join(tmpdir(), "hsd-exec-"));
    try {
      const repo = join(tmp, "repo");
      initGitRepo(repo);
      const fakeClaude = join(tmp, "fake-claude.mjs");
      writeFileSync(
        fakeClaude,
        `#!/usr/bin/env node\nconsole.log("SOTA_PLAN_READY:" + process.argv.slice(2).join("|").slice(0, 60));\n`,
        "utf8"
      );
      chmodSync(fakeClaude, 0o755);

      const r = runDispatch(
        [
          "--mode",
          "plan-implement",
          "--cwd",
          repo,
          "--runner",
          "claude",
          "--prompt",
          "/plan-implement build monitor with qwen",
          "--json",
        ],
        { ETABLI_CLAUDE_BIN: fakeClaude }
      );
      assert.equal(r.status, 0, r.stderr);
      const out = JSON.parse(r.stdout);
      assert.equal(out.runner, "claude");
      assert.equal(out.model, "claude-opus-5-5");
      assert.equal(out.effort, "high");
      assert.equal(out.exitCode, 0);
      assert.match(out.stdout, /SOTA_PLAN_READY:/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
