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

function makeExec(dir, name, body = "#!/usr/bin/env node\n") {
  const p = join(dir, name);
  writeFileSync(p, body, "utf8");
  chmodSync(p, 0o755);
  return p;
}

// The host's own ETABLI_* overrides would hide a wrong default.
const HOST_ENV = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("ETABLI_")));

function runDispatch(args, env = {}, input = undefined) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: "utf8",
    input,
    env: { ...HOST_ENV, ...env },
    timeout: 20000,
  });
}

describe("hybrid-sota-dispatch", () => {
  test("usage errors exit 2 on invalid flags, modes, model ids, or relative/non-exec binary overrides", () => {
    const tmp = mkdtempSync(join(tmpdir(), "hsd-usage-"));
    try {
      const repo = join(tmp, "repo");
      initGitRepo(repo);

      assert.equal(runDispatch([]).status, 2);
      assert.equal(
        runDispatch(["--mode", "plan-implement", "--prompt", "hi", "--model", "-bad"]).status,
        2
      );
      assert.equal(runDispatch(["--help"]).status, 0);

      // Relative binary override must be rejected
      const rRel = runDispatch(
        ["--mode", "plan-implement", "--cwd", repo, "--runner", "claude", "--prompt", "hi", "--print-argv"],
        { ETABLI_CLAUDE_BIN: "./relative/claude" }
      );
      assert.equal(rRel.status, 2);
      assert.match(rRel.stderr, /must be an absolute path/);

      // Non-executable file override must be rejected
      const nonExec = join(tmp, "not-exec");
      writeFileSync(nonExec, "x", "utf8");
      const rNoExec = runDispatch(
        ["--mode", "plan-implement", "--cwd", repo, "--runner", "claude", "--prompt", "hi", "--print-argv"],
        { ETABLI_CLAUDE_BIN: nonExec }
      );
      assert.equal(rNoExec.status, 2);
      assert.match(rNoExec.stderr, /not executable/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("resolves claude (Opus 5.6 high), codex (GPT-6.3 Astra medium), agy (Gemini Neon high) and enforces read-only flags on review/adversary", () => {
    const tmp = mkdtempSync(join(tmpdir(), "hsd-argv-"));
    try {
      const repo = join(tmp, "repo");
      initGitRepo(repo);
      const fakeClaude = makeExec(tmp, "claude");
      const fakeCodex = makeExec(tmp, "codex");
      const fakeAgy = makeExec(tmp, "agy");

      // plan-implement on claude
      const rClaude = runDispatch(
        ["--mode", "plan-implement", "--cwd", repo, "--runner", "claude", "--prompt", "/plan-implement build vigie with qwen", "--print-argv"],
        { ETABLI_CLAUDE_BIN: fakeClaude }
      );
      assert.equal(rClaude.status, 0, rClaude.stderr);
      const jClaude = JSON.parse(rClaude.stdout);
      assert.equal(jClaude.runner, "claude");
      assert.equal(jClaude.model, "claude-opus-5-6");
      assert.equal(jClaude.effort, "high");
      assert.equal(jClaude.readOnly, false);
      assert.equal(jClaude.usesStdin, true);
      assert.deepEqual(jClaude.args, ["-p", "--model", "claude-opus-5-6", "--effort", "high"]);

      // review on claude -> read-only (--permission-mode plan) and NO PLAN.md edit prompt!
      const rRevClaude = runDispatch(
        ["--mode", "review", "--cwd", repo, "--runner", "claude", "--prompt", "/review diff hybrid", "--print-argv"],
        { ETABLI_CLAUDE_BIN: fakeClaude }
      );
      assert.equal(rRevClaude.status, 0, rRevClaude.stderr);
      const jRevClaude = JSON.parse(rRevClaude.stdout);
      assert.equal(jRevClaude.readOnly, true);
      assert.ok(jRevClaude.args.includes("--permission-mode"));
      assert.ok(jRevClaude.args.includes("plan"));
      assert.match(jRevClaude.promptPreview, /STRICTLY READ-ONLY/);
      assert.doesNotMatch(jRevClaude.promptPreview, /Set `Execution: hybrid` in `PLAN.md`/);

      // adversary on codex -> -s read-only + stdin '-'
      const rAdvCodex = runDispatch(
        ["--mode", "adversary", "--cwd", repo, "--runner", "codex", "--prompt", "/adversary check sota", "--print-argv"],
        { ETABLI_CODEX_BIN: fakeCodex }
      );
      assert.equal(rAdvCodex.status, 0, rAdvCodex.stderr);
      const jAdvCodex = JSON.parse(rAdvCodex.stdout);
      assert.equal(jAdvCodex.runner, "codex");
      assert.equal(jAdvCodex.model, "gpt-6.3-astra");
      assert.equal(jAdvCodex.effort, "medium");
      assert.deepEqual(jAdvCodex.args, [
        "exec",
        "-m",
        "gpt-6.3-astra",
        "-c",
        'model_reasoning_effort="medium"',
        "-s",
        "read-only",
        "-",
      ]);

      // review on agy -> --mode plan + ETABLI_HYBRID_AGY_MODEL override
      const rAgy = runDispatch(
        ["--mode", "review", "--cwd", repo, "--runner", "agy", "--prompt", "/review hybrid", "--print-argv"],
        { ETABLI_AGY_BIN: fakeAgy, ETABLI_HYBRID_AGY_MODEL: "gemini-5-neon" }
      );
      assert.equal(rAgy.status, 0, rAgy.stderr);
      const jAgy = JSON.parse(rAgy.stdout);
      assert.equal(jAgy.model, "gemini-5-neon");
      assert.equal(jAgy.effort, "high");
      assert.ok(jAgy.args.includes("--mode"));
      assert.ok(jAgy.args.includes("plan"));
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("refuses work-org repo with exit 4 EVEN WHEN inherited GIT_DIR points to a personal repo", () => {
    const tmp = mkdtempSync(join(tmpdir(), "hsd-workorg-"));
    try {
      const fakeHome = join(tmp, "home");
      mkdirSync(join(fakeHome, ".config/etabli"), { recursive: true });
      writeFileSync(join(fakeHome, ".config/etabli/work-orgs"), "acme-corp\n", "utf8");
      const personalRepo = join(tmp, "personal-repo");
      const workRepo = join(tmp, "work-repo");
      initGitRepo(personalRepo, "git@github.com:Tonours/personal.git");
      initGitRepo(workRepo, "git@github.com:acme-corp/payments.git");
      const fakeClaude = makeExec(tmp, "claude");

      const r = runDispatch(
        ["--mode", "plan-implement", "--cwd", workRepo, "--runner", "claude", "--prompt", "/plan-implement fix with qwen", "--print-argv"],
        {
          HOME: fakeHome,
          ETABLI_CLAUDE_BIN: fakeClaude,
          GIT_DIR: join(personalRepo, ".git"),
        }
      );
      assert.equal(r.status, 4);
      assert.match(r.stderr, /WORK_ORG_DISABLED/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("handles 150KB prompt via --prompt-stdin without E2BIG and flushes 100KB JSON stdout intact with clean UTF-8", () => {
    const tmp = mkdtempSync(join(tmpdir(), "hsd-large-"));
    try {
      const repo = join(tmp, "repo");
      initGitRepo(repo);
      const fakeClaude = makeExec(
        tmp,
        "claude",
        `#!/usr/bin/env node
import { readFileSync } from "node:fs";
const input = readFileSync(0, "utf8");
// Emit >128KB with 4-byte emoji right across the truncation boundary to verify clean UTF-8 slicing + full JSON flush
process.stdout.write("😀".repeat(40000) + "LEN=" + input.length + "\\n");
`
      );

      const bigPrompt = "/plan-implement with qwen " + "x".repeat(150000);
      const r = runDispatch(
        ["--mode", "plan-implement", "--cwd", repo, "--runner", "claude", "--prompt-stdin", "--json"],
        { ETABLI_CLAUDE_BIN: fakeClaude },
        bigPrompt
      );
      assert.equal(r.status, 0, r.stderr);
      const out = JSON.parse(r.stdout);
      assert.equal(out.exitCode, 0);
      assert.match(out.stdout, /LEN=150/);
      assert.equal(out.stdout.includes("\uFFFD"), false, "truncated UTF-8 must not contain replacement char");
      assert.ok(Buffer.byteLength(out.stdout, "utf8") <= 128 * 1024);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
