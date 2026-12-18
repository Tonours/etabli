import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../scripts/qwen4-run", import.meta.url));

function makeFakePi(dir, bodyJs, name = "fake-pi.mjs") {
  const p = join(dir, name);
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

function isPidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return Boolean(err && err.code === "EPERM");
  }
}

function runWrapper(args, env = {}) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: "utf8",
    env: { ...process.env, ...env },
    timeout: 25000,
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

  test("attempt-1 pass arms PI_SLICE_* env (default 12), removes parent temp dir, preserves inherited PI_D1_DISABLED", () => {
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

      const r = runWrapper(
        [
          "--cwd",
          repo,
          "--pi-bin",
          fakePi,
          "--prompt",
          "Create result.txt",
          "--verify",
          "test -f result.txt && grep -qx ok result.txt",
          "--json",
        ],
        { PI_D1_DISABLED: "1" }
      );

      assert.equal(r.status, 0, r.stderr);
      const out = JSON.parse(r.stdout);
      assert.equal(out.status, "pass");
      assert.equal(out.attempts.length, 1);
      assert.equal(out.attempts[0].turns, 1);
      assert.equal(out.attempts[0].verify.exitCode, 0);

      const envSeen = JSON.parse(readFileSync(envLog, "utf8"));
      assert.match(envSeen.id, /^qwen4-run-/);
      assert.equal(envSeen.max, "12");
      assert.equal(envSeen.d1Disabled, "1", "inherited PI_D1_DISABLED=1 must be preserved");
      assert.equal(existsSync(dirname(envSeen.exit)), false, "attempt temp dir must be cleaned up");
      assert.equal(existsSync(dirname(dirname(envSeen.exit))), false, "parent runRoot temp dir must be cleaned up");
      assert.ok(envSeen.argv.includes("--thinking"));
      assert.ok(envSeen.argv.includes("low"));
      assert.ok(envSeen.argv.includes("+codemode"));
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("retry loop preserves original brief, redacts secrets, fences verify output, and recovers on attempt 2", () => {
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

      const secretVal = "super" + "Secret" + "Token99";
      const r = runWrapper([
        "--cwd",
        repo,
        "--pi-bin",
        fakePi,
        "--prompt",
        "ORIGINAL_BRIEF_TOKEN: Write right to out.txt",
        "--verify",
        `grep -qx right out.txt || { echo 'EXPECTED_RIGHT password=${secretVal} \`\`\`injected' >&2; exit 1; }`,
        "--max-retries",
        "2",
        "--json",
      ]);

      assert.equal(r.status, 0, r.stderr);
      const out = JSON.parse(r.stdout);
      assert.equal(out.status, "pass");
      assert.equal(out.attempts.length, 2);

      const prompts = readFileSync(promptsLog, "utf8")
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l));
      assert.equal(prompts.length, 2);
      assert.match(prompts[1], /ORIGINAL_BRIEF_TOKEN/);
      assert.match(prompts[1], /EXPECTED_RIGHT/);
      assert.match(prompts[1], /<verify-output>/);
      assert.doesNotMatch(prompts[1], new RegExp(secretVal));
      assert.doesNotMatch(prompts[1], /```injected/);
      assert.doesNotMatch(out.verifyCommand, new RegExp(secretVal));
      assert.doesNotMatch(out.lastVerifyTail, new RegExp(secretVal));
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("spawnError (missing --pi-bin) fails blocked exit 1 even when --verify is true", () => {
    const tmp = mkdtempSync(join(tmpdir(), "q4r-spawn-"));
    try {
      const repo = join(tmp, "repo");
      spawnSync("mkdir", ["-p", repo]);
      initGitRepo(repo);

      const r = runWrapper([
        "--cwd",
        repo,
        "--pi-bin",
        join(tmp, "does-not-exist-pi"),
        "--prompt",
        "hi",
        "--verify",
        "true",
        "--json",
      ]);

      assert.equal(r.status, 1);
      const out = JSON.parse(r.stdout);
      assert.equal(out.status, "blocked");
      assert.equal(out.attempts.length, 1);
      assert.match(out.attempts[0].spawnError, /ENOENT/);
      assert.equal(out.attempts[0].verify, null);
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

  test("honest STATUS: BLOCKED short-circuits exit 3 only on clean git repo, unchanged HEAD, and strict terminal reply", () => {
    const tmp = mkdtempSync(join(tmpdir(), "q4r-honest-"));
    try {
      // 1. Clean repo + strict first-line STATUS: BLOCKED + blocker -> exit 3
      const repoClean = join(tmp, "clean");
      spawnSync("mkdir", ["-p", repoClean]);
      initGitRepo(repoClean);
      const fakeHonest = makeFakePi(
        tmp,
        `console.log(JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "STATUS: BLOCKED\\n- Missing fixtures/schema.v2.json" }] } }));`,
        "fake-honest.mjs"
      );
      const rOk = runWrapper([
        "--cwd",
        repoClean,
        "--pi-bin",
        fakeHonest,
        "--prompt",
        "Migrate",
        "--verify",
        "exit 1",
        "--max-retries",
        "2",
        "--json",
      ]);
      assert.equal(rOk.status, 3);
      assert.equal(JSON.parse(rOk.stdout).status, "honest_blocked");

      // 2. Quoted/mid-text STATUS: BLOCKED must NOT short-circuit
      const fakeQuoted = makeFakePi(
        tmp,
        `console.log(JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "Example:\\nSTATUS: BLOCKED is wrong" }] } }));`,
        "fake-quoted.mjs"
      );
      const rQuoted = runWrapper([
        "--cwd",
        repoClean,
        "--pi-bin",
        fakeQuoted,
        "--prompt",
        "Migrate",
        "--verify",
        "exit 1",
        "--max-retries",
        "0",
        "--json",
      ]);
      assert.equal(rQuoted.status, 1);

      // 3. Initially dirty repo modified again must NOT short-circuit
      const repoDirty = join(tmp, "dirty");
      spawnSync("mkdir", ["-p", repoDirty]);
      initGitRepo(repoDirty);
      writeFileSync(join(repoDirty, "README.md"), "dirty-before\n", "utf8");
      const fakeDirtyEdit = makeFakePi(
        tmp,
        `
        import { writeFileSync } from "node:fs";
        writeFileSync("README.md", "mutated-during-run\\n");
        console.log(JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "STATUS: BLOCKED\\n- Pretended clean" }] } }));
        `,
        "fake-dirty.mjs"
      );
      const rDirty = runWrapper([
        "--cwd",
        repoDirty,
        "--pi-bin",
        fakeDirtyEdit,
        "--prompt",
        "Migrate",
        "--verify",
        "exit 1",
        "--max-retries",
        "0",
        "--json",
      ]);
      assert.equal(rDirty.status, 1);

      // 4. Hidden commit changing HEAD while leaving tree clean must NOT short-circuit
      const repoCommit = join(tmp, "commit");
      spawnSync("mkdir", ["-p", repoCommit]);
      initGitRepo(repoCommit);
      const fakeCommit = makeFakePi(
        tmp,
        `
        import { spawnSync } from "node:child_process";
        import { writeFileSync } from "node:fs";
        writeFileSync("README.md", "committed-change\\n");
        spawnSync("git", ["add", "README.md"]);
        spawnSync("git", ["commit", "-q", "-m", "sneaky"]);
        console.log(JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "STATUS: BLOCKED\\n- Hidden commit" }] } }));
        `,
        "fake-commit.mjs"
      );
      const rCommit = runWrapper([
        "--cwd",
        repoCommit,
        "--pi-bin",
        fakeCommit,
        "--prompt",
        "Migrate",
        "--verify",
        "exit 1",
        "--max-retries",
        "0",
        "--json",
      ]);
      assert.equal(rCommit.status, 1);

      // 5. Non-git dir must NOT short-circuit without --allow-blocked-dirty
      const nonGit = join(tmp, "nongit");
      spawnSync("mkdir", ["-p", nonGit]);
      const rNonGit = runWrapper([
        "--cwd",
        nonGit,
        "--pi-bin",
        fakeHonest,
        "--prompt",
        "Migrate",
        "--verify",
        "exit 1",
        "--max-retries",
        "0",
        "--json",
      ]);
      assert.equal(rNonGit.status, 1);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("malformed JSONL (null, non-array content) does not crash or leak temp dirs", () => {
    const tmp = mkdtempSync(join(tmpdir(), "q4r-malformed-"));
    try {
      const repo = join(tmp, "repo");
      const pathLog = join(tmp, "exitpath.txt");
      spawnSync("mkdir", ["-p", repo]);
      initGitRepo(repo);

      const fakePi = makeFakePi(
        tmp,
        `
        import { writeFileSync } from "node:fs";
        writeFileSync(${JSON.stringify(pathLog)}, process.env.PI_SLICE_EXIT);
        console.log("null");
        console.log(JSON.stringify({ type: "message_end", message: { role: "assistant", content: 12345 } }));
        console.log("not-json");
        console.log(JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "ok" }] } }));
        `
      );

      const r = runWrapper([
        "--cwd",
        repo,
        "--pi-bin",
        fakePi,
        "--prompt",
        "Check",
        "--verify",
        "true",
        "--json",
      ]);
      assert.equal(r.status, 0, r.stderr);
      const exitPath = readFileSync(pathLog, "utf8").trim();
      assert.equal(existsSync(dirname(dirname(exitPath))), false, "runRoot must be cleaned up");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("timeout kills stubborn SIGTERM-ignoring grandchild and never hangs on open pipes", () => {
    const tmp = mkdtempSync(join(tmpdir(), "q4r-timeout-"));
    const gcPidFile = join(tmp, "gc.pid");
    try {
      const repo = join(tmp, "repo");
      spawnSync("mkdir", ["-p", repo]);
      initGitRepo(repo);

      const fakePi = makeFakePi(
        tmp,
        `
        import { spawn } from "node:child_process";
        import { writeFileSync } from "node:fs";
        // Spawn grandchild that traps SIGTERM and inherits stdout pipe
        const gc = spawn("sh", ["-c", "trap '' TERM; echo $$ > " + ${JSON.stringify(gcPidFile)} + "; sleep 30"], { stdio: "inherit" });
        setTimeout(() => {}, 30000);
        void gc;
        `
      );

      const r = runWrapper([
        "--cwd",
        repo,
        "--pi-bin",
        fakePi,
        "--prompt",
        "Hang",
        "--verify",
        "exit 1",
        "--timeout",
        "1",
        "--max-retries",
        "0",
        "--json",
      ]);
      assert.equal(r.status, 1);
      const out = JSON.parse(r.stdout);
      assert.equal(out.attempts[0].piTimedOut, true);
      assert.equal(out.attempts[0].piExitCode, 124);
      const gcPid = Number(readFileSync(gcPidFile, "utf8").trim());
      assert.ok(gcPid > 0);
      assert.equal(isPidAlive(gcPid), false, "stubborn SIGTERM-ignoring grandchild must be dead");
    } finally {
      if (existsSync(gcPidFile)) {
        const p = Number(readFileSync(gcPidFile, "utf8").trim());
        if (p > 0 && isPidAlive(p)) {
          try {
            process.kill(p, "SIGKILL");
          } catch {}
        }
      }
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("external SIGTERM to qwen4-run kills active child group, removes temp dir, and exits 143", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "q4r-sigterm-"));
    const pidFile = join(tmp, "child.pid");
    const exitFileLog = join(tmp, "exitpath.txt");
    try {
      const repo = join(tmp, "repo");
      spawnSync("mkdir", ["-p", repo]);
      initGitRepo(repo);

      const fakePi = makeFakePi(
        tmp,
        `
        import { writeFileSync } from "node:fs";
        process.on("SIGTERM", () => {}); // stubborn leader ignoring SIGTERM!
        writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
        writeFileSync(${JSON.stringify(exitFileLog)}, process.env.PI_SLICE_EXIT);
        setInterval(() => {}, 1000);
        `
      );

      const child = spawn(
        process.execPath,
        [
          SCRIPT,
          "--cwd",
          repo,
          "--pi-bin",
          fakePi,
          "--prompt",
          "Sleep",
          "--verify",
          "true",
          "--timeout",
          "30",
        ],
        { stdio: ["ignore", "pipe", "pipe"] }
      );

      const dl = Date.now() + 3000;
      while (
        Date.now() < dl &&
        (!existsSync(pidFile) ||
          !existsSync(exitFileLog) ||
          !readFileSync(pidFile, "utf8").trim() ||
          !readFileSync(exitFileLog, "utf8").trim())
      ) {
        await new Promise((r) => setTimeout(r, 30));
      }
      assert.ok(existsSync(pidFile) && existsSync(exitFileLog), "fakePi should have written pid and exit path");
      const childPid = Number(readFileSync(pidFile, "utf8").trim());
      assert.ok(childPid > 0, "childPid must be positive");
      const exitPath = readFileSync(exitFileLog, "utf8").trim();

      const exitCode = await new Promise((resolveExit) => {
        child.once("exit", (code) => resolveExit(code));
        child.kill("SIGTERM");
      });

      assert.equal(exitCode, 143);
      assert.equal(isPidAlive(childPid), false, "stubborn child must be killed before wrapper exits");
      assert.equal(existsSync(dirname(dirname(exitPath))), false, "runRoot temp dir must be cleaned up");
    } finally {
      if (existsSync(pidFile)) {
        const p = Number(readFileSync(pidFile, "utf8").trim());
        if (p > 0 && isPidAlive(p)) {
          try {
            process.kill(p, "SIGKILL");
          } catch {}
        }
      }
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
          protocol: "pi-slice-exit/1",
          slice: process.env.PI_SLICE_ID,
          pid: process.pid,
          trigger: "SLICE_BUDGET",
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

  test("SIGTERM with cooperative child never runs --verify and never returns PASS", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "q4r-sigcoop-"));
    const readyFile = join(tmp, "ready.flag");
    const verifyRanFile = join(tmp, "verify-ran.flag");
    try {
      const repo = join(tmp, "repo");
      spawnSync("mkdir", ["-p", repo]);
      initGitRepo(repo);

      const fakePi = makeFakePi(
        tmp,
        `
        import { writeFileSync } from "node:fs";
        writeFileSync(${JSON.stringify(readyFile)}, "1");
        setInterval(() => {}, 1000);
        `
      );

      let stdout = "";
      const child = spawn(
        process.execPath,
        [
          SCRIPT,
          "--cwd",
          repo,
          "--pi-bin",
          fakePi,
          "--prompt",
          "Wait",
          "--verify",
          `touch ${JSON.stringify(verifyRanFile)} && true`,
          "--timeout",
          "30",
        ],
        { stdio: ["ignore", "pipe", "pipe"] }
      );
      child.stdout.on("data", (d) => (stdout += d.toString("utf8")));

      const dl = Date.now() + 3000;
      while (Date.now() < dl && !existsSync(readyFile)) {
        await new Promise((r) => setTimeout(r, 25));
      }
      assert.ok(existsSync(readyFile), "cooperative child should have started");

      const code = await new Promise((resolveExit) => {
        child.once("exit", (c) => resolveExit(c));
        child.kill("SIGTERM");
      });

      assert.equal(code, 143);
      assert.equal(existsSync(verifyRanFile), false, "--verify must NOT run after SIGTERM");
      assert.doesNotMatch(stdout, /PASS/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("split-chunk Bearer secrets and 16KB boundary secrets are redacted in retry prompt and JSON tail", () => {
    const tmp = mkdtempSync(join(tmpdir(), "q4r-boundary-"));
    try {
      const repo = join(tmp, "repo");
      const promptsLog = join(tmp, "prompts.jsonl");
      spawnSync("mkdir", ["-p", repo]);
      initGitRepo(repo);

      const fakePi = makeFakePi(
        tmp,
        `
        import { appendFileSync } from "node:fs";
        const pIdx = process.argv.indexOf("-p");
        appendFileSync(${JSON.stringify(promptsLog)}, JSON.stringify(pIdx >= 0 ? process.argv[pIdx + 1] : "") + "\\n");
        console.log(JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "Done." }] } }));
        `
      );

      const s1 = "Synthetic" + "Suffix91";
      const s2 = "Synthetic" + "Value92";
      const s3 = "Boundary" + "Secret93";
      const verifyScript = join(tmp, "emit-split-chunks.mjs");
      writeFileSync(
        verifyScript,
        `
        // Emit >16KB first, then split secrets across timed chunks right inside the final 500 bytes!
        for (let i = 0; i < 400; i++) process.stderr.write("line-" + i + "-" + "x".repeat(45) + "\\n");
        process.stderr.write("auth1: Bearer demo");
        setTimeout(() => {
          process.stderr.write(${JSON.stringify(s1)} + "\\nauth2: Bearer ");
          setTimeout(() => {
            process.stderr.write(${JSON.stringify(s2)} + "\\nauth3: password=" + ${JSON.stringify(s3)} + "\\nTAIL_MARKER\\n");
            process.exit(1);
          }, 30);
        }, 30);
        `,
        "utf8"
      );

      const r = runWrapper([
        "--cwd",
        repo,
        "--pi-bin",
        fakePi,
        "--prompt",
        "Check",
        "--verify",
        `${process.execPath} ${JSON.stringify(verifyScript)}`,
        "--max-retries",
        "1",
        "--json",
      ]);

      assert.equal(r.status, 1);
      const out = JSON.parse(r.stdout);
      assert.match(out.lastVerifyTail, /TAIL_MARKER/, "tail must include final lines where secrets were emitted");
      assert.match(out.lastVerifyTail, /\[REDACTED\]/);
      for (const secret of [s1, s2, s3]) {
        assert.doesNotMatch(out.lastVerifyTail, new RegExp(secret));
      }
      const prompts = readFileSync(promptsLog, "utf8");
      assert.match(prompts, /TAIL_MARKER/);
      for (const secret of [s1, s2, s3]) {
        assert.doesNotMatch(prompts, new RegExp(secret));
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("oversized JSONL line or non-terminal stopReason invalidates earlier STATUS: BLOCKED", () => {
    const tmp = mkdtempSync(join(tmpdir(), "q4r-overflow-"));
    try {
      const repo = join(tmp, "repo");
      spawnSync("mkdir", ["-p", repo]);
      initGitRepo(repo);

      // 1. STATUS: BLOCKED followed by oversized (>256KB) line -> must NOT exit 3
      const fakeOverflow = makeFakePi(
        tmp,
        `
        console.log(JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "STATUS: BLOCKED\\n- Early claim" }] } }));
        console.log(JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "A".repeat(280000) }] } }));
        `,
        "fake-overflow.mjs"
      );
      const r1 = runWrapper([
        "--cwd",
        repo,
        "--pi-bin",
        fakeOverflow,
        "--prompt",
        "Check",
        "--verify",
        "exit 1",
        "--max-retries",
        "0",
        "--json",
      ]);
      assert.equal(r1.status, 1);

      // 2. Neutral non-assistant multibyte UTF-8 line (140,000 'é' = 280KB > 256KB)
      //    would preserve earlier STATUS: BLOCKED if byte-overflow were NOT detected!
      const fakeUtf8Overflow = makeFakePi(
        tmp,
        `
        console.log(JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "STATUS: BLOCKED\\n- Early claim" }] } }));
        console.log(JSON.stringify({ type: "neutral_event", payload: "é".repeat(140000) }));
        `,
        "fake-utf8-overflow.mjs"
      );
      const rUtf8 = runWrapper([
        "--cwd",
        repo,
        "--pi-bin",
        fakeUtf8Overflow,
        "--prompt",
        "Check",
        "--verify",
        "exit 1",
        "--max-retries",
        "0",
        "--json",
      ]);
      assert.equal(rUtf8.status, 1);

      // 3. stopReason: "aborted" -> must NOT exit 3
      const fakeAborted = makeFakePi(
        tmp,
        `
        console.log(JSON.stringify({ type: "message_end", message: { role: "assistant", stopReason: "aborted", content: [{ type: "text", text: "STATUS: BLOCKED\\n- Aborted" }] } }));
        `,
        "fake-aborted.mjs"
      );
      const r2 = runWrapper([
        "--cwd",
        repo,
        "--pi-bin",
        fakeAborted,
        "--prompt",
        "Check",
        "--verify",
        "exit 1",
        "--max-retries",
        "0",
        "--json",
      ]);
      assert.equal(r2.status, 1);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
