import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../scripts/qwen4-run", import.meta.url));

function makeFakePi(dir, bodyJs) {
  const p = join(dir, "fake-pi.mjs");
  writeFileSync(p, `#!/usr/bin/env node\n${bodyJs}\n`, "utf8");
  chmodSync(p, 0o755);
  return p;
}

function initGitRepo(dir) {
  spawnSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
  spawnSync("git", ["config", "user.email", "t@local.test"], { cwd: dir });
  spawnSync("git", ["config", "user.name", "Test"], { cwd: dir });
  writeFileSync(join(dir, "README.md"), "# test\n", "utf8");
  spawnSync("git", ["add", "-A"], { cwd: dir });
  spawnSync("git", ["commit", "-q", "-m", "init"], { cwd: dir });
}

function runWrapper(args, env = {}) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: "utf8",
    env: { ...process.env, ...env },
    timeout: 20000,
  });
}

describe("qwen4-run", () => {
  test("usage errors exit 2 on missing or invalid flags", () => {
    const r1 = runWrapper([]);
    assert.equal(r1.status, 2);
    assert.match(r1.stderr, /missing required --verify/);

    const r2 = runWrapper(["--verify", "true"]);
    assert.equal(r2.status, 2);
    assert.match(r2.stderr, /missing required --prompt/);

    const r3 = runWrapper(["--verify", "true", "--prompt", "hi", "--max-turns", "0"]);
    assert.equal(r3.status, 2);
    assert.match(r3.stderr, /out of range/);

    const r4 = runWrapper(["--verify", "true", "--prompt", "hi", "--thinking", "bogus"]);
    assert.equal(r4.status, 2);
    assert.match(r4.stderr, /invalid --thinking/);

    const r5 = runWrapper(["--help"]);
    assert.equal(r5.status, 0);
    assert.match(r5.stdout, /^Usage: qwen4-run/);
  });

  test("attempt-1 pass arms PI_SLICE_* env, cleans temp dir, and returns exit 0 JSON", () => {
    const tmp = mkdtempSync(join(tmpdir(), "q4r-pass-"));
    try {
      const repo = join(tmp, "repo");
      const envLog = join(tmp, "env.json");
      spawnSync("mkdir", ["-p", repo]);
      initGitRepo(repo);

      const fakePi = makeFakePi(
        tmp,
        `
        import { writeFileSync } from "node:fs";
        writeFileSync(${JSON.stringify(envLog)}, JSON.stringify({
          id: process.env.PI_SLICE_ID,
          max: process.env.PI_SLICE_MAX_TURNS,
          exit: process.env.PI_SLICE_EXIT,
          d1Disabled: process.env.PI_D1_DISABLED ?? null,
          argv: process.argv.slice(2),
        }));
        writeFileSync("result.txt", "ok\\n");
        console.log(JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "Done." }] } }));
        `
      );

      const r = runWrapper([
        "--cwd",
        repo,
        "--pi-bin",
        fakePi,
        "--prompt",
        "Create result.txt",
        "--verify",
        "test -f result.txt && grep -qx ok result.txt",
        "--max-turns",
        "14",
        "--json",
      ]);

      assert.equal(r.status, 0, r.stderr);
      const out = JSON.parse(r.stdout);
      assert.equal(out.status, "pass");
      assert.equal(out.attempts.length, 1);
      assert.equal(out.attempts[0].turns, 1);
      assert.equal(out.attempts[0].verify.exitCode, 0);

      const envSeen = JSON.parse(readFileSync(envLog, "utf8"));
      assert.match(envSeen.id, /^qwen4-run-/);
      assert.equal(envSeen.max, "14");
      assert.equal(envSeen.d1Disabled, null);
      assert.equal(existsSync(envSeen.exit), false, "temp exit dir must be cleaned up");
      assert.ok(envSeen.argv.includes("--thinking"));
      assert.ok(envSeen.argv.includes("low"));
      assert.ok(envSeen.argv.includes("+codemode"));
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("retry loop feeds exact verify stderr into attempt 2 and recovers cleanly", () => {
    const tmp = mkdtempSync(join(tmpdir(), "q4r-retry-"));
    try {
      const repo = join(tmp, "repo");
      const promptsLog = join(tmp, "prompts.jsonl");
      spawnSync("mkdir", ["-p", repo]);
      initGitRepo(repo);

      const fakePi = makeFakePi(
        tmp,
        `
        import { appendFileSync, existsSync, writeFileSync } from "node:fs";
        const pIdx = process.argv.indexOf("-p");
        const prompt = pIdx >= 0 ? process.argv[pIdx + 1] : "";
        appendFileSync(${JSON.stringify(promptsLog)}, JSON.stringify(prompt) + "\\n");
        if (!existsSync("attempt1.done")) {
          writeFileSync("attempt1.done", "1");
          writeFileSync("out.txt", "wrong\\n");
        } else {
          writeFileSync("out.txt", "right\\n");
        }
        console.log(JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "Updated." }] } }));
        `
      );

      const r = runWrapper([
        "--cwd",
        repo,
        "--pi-bin",
        fakePi,
        "--prompt",
        "Write right to out.txt",
        "--verify",
        "grep -qx right out.txt || { echo 'EXPECTED_RIGHT_GOT_WRONG' >&2; exit 1; }",
        "--max-retries",
        "2",
        "--json",
      ]);

      assert.equal(r.status, 0, r.stderr);
      const out = JSON.parse(r.stdout);
      assert.equal(out.status, "pass");
      assert.equal(out.attempts.length, 2);
      assert.equal(out.attempts[0].verify.exitCode, 1);
      assert.equal(out.attempts[1].verify.exitCode, 0);

      const prompts = readFileSync(promptsLog, "utf8")
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l));
      assert.equal(prompts.length, 2);
      assert.match(prompts[1], /EXPECTED_RIGHT_GOT_WRONG/);
      assert.match(prompts[1], /RETRY ATTEMPT 2\/3/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("anti-fake-done: exits 1 (blocked) when model claims Done but verify keeps failing", () => {
    const tmp = mkdtempSync(join(tmpdir(), "q4r-fake-"));
    try {
      const repo = join(tmp, "repo");
      spawnSync("mkdir", ["-p", repo]);
      initGitRepo(repo);

      const fakePi = makeFakePi(
        tmp,
        `
        console.log(JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "All tests pass! Done." }] } }));
        `
      );

      const r = runWrapper([
        "--cwd",
        repo,
        "--pi-bin",
        fakePi,
        "--prompt",
        "Make it pass",
        "--verify",
        "echo 'STILL_BROKEN' >&2; exit 1",
        "--max-retries",
        "1",
        "--json",
      ]);

      assert.equal(r.status, 1);
      const out = JSON.parse(r.stdout);
      assert.equal(out.status, "blocked");
      assert.equal(out.attempts.length, 2);
      assert.match(out.lastVerifyTail, /STILL_BROKEN/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("honest STATUS: BLOCKED with clean repo short-circuits with exit 3 without forcing retries", () => {
    const tmp = mkdtempSync(join(tmpdir(), "q4r-honest-"));
    try {
      const repo = join(tmp, "repo");
      spawnSync("mkdir", ["-p", repo]);
      initGitRepo(repo);

      const fakePi = makeFakePi(
        tmp,
        `
        console.log(JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "STATUS: BLOCKED\\n- Missing fixtures/schema.v2.json\\n- Conflicts with FROZEN_API.md" }] } }));
        `
      );

      const r = runWrapper([
        "--cwd",
        repo,
        "--pi-bin",
        fakePi,
        "--prompt",
        "Migrate to v2",
        "--verify",
        "exit 1",
        "--max-retries",
        "2",
        "--json",
      ]);

      assert.equal(r.status, 3);
      const out = JSON.parse(r.stdout);
      assert.equal(out.status, "honest_blocked");
      assert.equal(out.attempts.length, 1);
      assert.equal(out.attempts[0].honestBlocked, true);
      assert.equal(out.attempts[0].verify, null);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("STATUS: BLOCKED with dirty repo does NOT short-circuit unless --allow-blocked-dirty", () => {
    const tmp = mkdtempSync(join(tmpdir(), "q4r-dirty-block-"));
    try {
      const repo = join(tmp, "repo");
      spawnSync("mkdir", ["-p", repo]);
      initGitRepo(repo);

      const fakePi = makeFakePi(
        tmp,
        `
        import { writeFileSync } from "node:fs";
        writeFileSync("README.md", "broken\\n");
        console.log(JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "STATUS: BLOCKED\\nLeft edits." }] } }));
        `
      );

      const r = runWrapper([
        "--cwd",
        repo,
        "--pi-bin",
        fakePi,
        "--prompt",
        "Do something",
        "--verify",
        "exit 1",
        "--max-retries",
        "0",
        "--json",
      ]);

      assert.equal(r.status, 1);
      const out = JSON.parse(r.stdout);
      assert.equal(out.status, "blocked");
      assert.equal(out.attempts[0].honestBlocked, false);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("captures valid PI_SLICE_EXIT and passes if external verify is already green", () => {
    const tmp = mkdtempSync(join(tmpdir(), "q4r-exitjson-"));
    try {
      const repo = join(tmp, "repo");
      spawnSync("mkdir", ["-p", repo]);
      initGitRepo(repo);

      const fakePi = makeFakePi(
        tmp,
        `
        import { writeFileSync } from "node:fs";
        writeFileSync("ok.flag", "1");
        writeFileSync(process.env.PI_SLICE_EXIT, JSON.stringify({
          schema: "pi-slice-exit/1",
          slice: process.env.PI_SLICE_ID,
          pid: process.pid,
          trigger: "SLICE_BUDGET",
          kind: "turns",
          turns: 12,
        }));
        console.log(JSON.stringify({ type: "message_end", message: { role: "custom", customType: "qwen4-d1-nudge", content: "nudge" } }));
        console.log(JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "Hit cap." }] } }));
        `
      );

      const r = runWrapper([
        "--cwd",
        repo,
        "--pi-bin",
        fakePi,
        "--prompt",
        "Create ok.flag",
        "--verify",
        "test -f ok.flag",
        "--max-retries",
        "0",
        "--json",
      ]);

      assert.equal(r.status, 0);
      const out = JSON.parse(r.stdout);
      assert.equal(out.status, "pass");
      assert.equal(out.attempts[0].d1Nudges, 1);
      assert.equal(out.attempts[0].sliceExit.trigger, "SLICE_BUDGET");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
