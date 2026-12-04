import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { batchReadsNudge, isLoneRead, nudgeMessage } from "../workflow/runtime/batch-reads-nudge.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const hook = join(root, "claude/hooks/batch-reads-nudge.mjs");

function session(t) {
  const dir = mkdtempSync(join(tmpdir(), "etabli-batch-reads-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const read = (n = 1) => ({ session_id: `s${n}`, tool_name: "Read", tool_input: { file_path: "/a" } });
const bash = (command, id = "s1") => ({ session_id: id, tool_name: "Bash", tool_input: { command } });
const edit = { session_id: "s1", tool_name: "Edit", tool_input: {} };

function replay(dir, steps) {
  const outputs = [];
  let now = 1_000_000;
  for (const [gap, payload] of steps) {
    now += gap;
    outputs.push(batchReadsNudge(payload, { now, dir }));
  }
  return outputs;
}

test("classifies lone read-only calls", () => {
  for (const command of ["cat a.ts", "rtk git show HEAD:a", "sed -n '1,20p' a", "git -C /r log -3", "grep -rn foo src | head -20", "ls -la", "find . -name '*.ts'"]) {
    assert.equal(isLoneRead("Bash", { command }), true, command);
  }
  for (const command of ["sed -i s/a/b/ f", "cat a && cat b", "cat a; cat b", "echo x > f", "git commit -m x", "git push", "find . -delete", "npm test", "cat $(ls)", "ls\nls", ""]) {
    assert.equal(isLoneRead("Bash", { command }), false, command);
  }
  assert.equal(isLoneRead("Grep", {}), true);
  assert.equal(isLoneRead("Edit", {}), false);
  assert.equal(isLoneRead("Bash", undefined), false);
});

test("nudges on the fourth turn after three lone reads, once per turn", (t) => {
  const dir = session(t);
  const out = replay(dir, [[0, read()], [3000, read()], [3000, read()], [3000, read()], [3000, read()]]);
  assert.deepEqual(out.slice(0, 3), [null, null, null]);
  assert.equal(out[3].hookSpecificOutput.hookEventName, "PreToolUse");
  assert.equal(out[3].hookSpecificOutput.additionalContext, nudgeMessage(3));
  assert.equal("permissionDecision" in out[3].hookSpecificOutput, false);
  assert.equal(out[4], null);
});

test("parallel calls in one turn count as one turn and do not nudge", (t) => {
  const dir = session(t);
  const out = replay(dir, [[0, read()], [3000, read()], [300, read()], [100, read()], [3000, read()], [3000, read()], [3000, read()], [3000, read()]]);
  assert.deepEqual(out.slice(0, 7), Array(7).fill(null));
  assert.notEqual(out[7], null);
  assert.equal(replay(session(t), [[0, read()], [3000, read()], [3000, read()], [3000, read()], [200, read()], [100, read()]]).filter(Boolean).length, 1);
});

test("a write, a compound command or a long pause resets the run", (t) => {
  for (const breaker of [[3000, edit], [3000, bash("cat a && cat b")], [200000, read()]]) {
    const out = replay(session(t), [[0, read()], [3000, read()], [3000, read()], breaker, [3000, read()]]);
    assert.deepEqual(out.filter(Boolean), []);
  }
});

test("repeats every third turn and keeps sessions apart", (t) => {
  const dir = session(t);
  const steps = Array.from({ length: 8 }, () => [3000, bash("git show HEAD")]);
  const hits = replay(dir, steps).flatMap((value, i) => (value ? [i] : []));
  assert.deepEqual(hits, [3, 6]);
  assert.equal(batchReadsNudge(read(2), { now: 9_000_000, dir }), null);
});

test("fails open on malformed payloads and an unusable state directory", (t) => {
  const dir = session(t);
  assert.equal(batchReadsNudge(null, { dir }), null);
  assert.equal(batchReadsNudge({ session_id: "s" }, { dir }), null);
  assert.throws(() => batchReadsNudge(read(), { dir: "/dev/null/x" }));
  for (const input of ["", "not json", "{}", '{"session_id":"s","tool_name":"Read"}']) {
    const run = spawnSync("node", [hook], { input, encoding: "utf8", env: { ...process.env, TMPDIR: "/dev/null/x" } });
    assert.equal(run.status, 0, input);
    assert.equal(run.stdout, "", input);
  }
});

test("hook prints additionalContext JSON on the fourth lone read", (t) => {
  const tmp = session(t);
  let last = "";
  for (let i = 0; i < 4; i += 1) {
    const result = spawnSync("node", [hook], { input: JSON.stringify(read()), encoding: "utf8", env: { ...process.env, TMPDIR: tmp } });
    assert.equal(result.status, 0);
    last = result.stdout;
    if (i < 3) spawnSync("node", ["-e", "setTimeout(()=>{},1100)"]);
  }
  assert.match(JSON.parse(last).hookSpecificOutput.additionalContext, /^Batch reads:/);
});
