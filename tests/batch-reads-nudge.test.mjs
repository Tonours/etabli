import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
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

let seq = 0;
const call = (session, tool_name, tool_input) => ({ session_id: session, tool_name, tool_input, tool_use_id: `toolu_${(seq += 1)}` });
const read = (n = 1) => call(`s${n}`, "Read", { file_path: "/a" });
const bash = (command, id = "s1") => call(id, "Bash", { command });
const edit = () => call("s1", "Edit", {});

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
  for (const command of ["cat a.ts", "rtk git show HEAD:a", "sed -n '1,20p' a", "sed -n \"5p\" a", "git -C /r log -3", "grep -rn foo src | head -20", "rg 'a|b;c' src", "ls -la", "find . -name '*.ts'"]) {
    assert.equal(isLoneRead("Bash", { command }), true, command);
  }
  for (const command of ["sed -i s/a/b/ f", "sed -n 'w out' a", "cat a && cat b", "cat a; cat b", "cat \\'; cat \\'", "sed -n '1p' report.txt>copy.txt", "sed -n '1p' a|sh", "sed -n '1p' $(id)", "echo x > f", "git commit -m x", "git push", "git branch -D x", "git branch topic", "git diff --output=f", "find . -delete", "npm test", "cat $(ls)", "ls\nls", "ls &", ""]) {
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
  for (const breaker of [[3000, edit()], [3000, bash("cat a && cat b")], [200000, read()]]) {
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

test("sessions keep separate runs", (t) => {
  const steps = Array.from({ length: 8 }, (_, i) => [3000, read(1 + (i % 2))]);
  const hits = replay(session(t), steps).flatMap((value, i) => (value ? [i] : []));
  assert.deepEqual(hits, [6, 7]);
});

test("turn boundaries sit at 1000 ms and 180 s", (t) => {
  const lone = (gap) => replay(session(t), [[0, read()], [3000, read()], [3000, read()], [gap, read()], [3000, read()]]);
  assert.equal(lone(1000).some(Boolean), false);
  assert.equal(lone(1001)[4], null);
  assert.notEqual(lone(1001)[3], null);
  const paused = (gap) => replay(session(t), [[0, read()], [3000, read()], [gap, read()], [3000, read()]]);
  assert.notEqual(paused(180000)[3], null);
  assert.equal(paused(180001)[3], null);
});

test("a payload without tool_use_id writes nothing", (t) => {
  const dir = session(t);
  assert.equal(batchReadsNudge({ session_id: "s", tool_name: "Read" }, { dir }), null);
  assert.deepEqual(readdirSync(dir), []);
});

test("a fifo planted as the log fails fast", (t) => {
  const dir = join(session(t), "private");
  assert.equal(batchReadsNudge(read(), { dir }), null);
  const [name] = readdirSync(dir);
  rmSync(join(dir, name));
  assert.equal(spawnSync("mkfifo", [join(dir, name)]).status, 0);
  const started = Date.now();
  assert.throws(() => batchReadsNudge(read(), { dir }));
  assert.ok(Date.now() - started < 2000);
});

test("two calls stamped in the same millisecond nudge once", (t) => {
  const dir = session(t);
  replay(dir, [[0, read()], [3000, read()], [3000, read()]]);
  const now = 1_012_000;
  const hits = [{ ...read(), tool_use_id: "a1" }, { ...read(), tool_use_id: "a2" }].map((payload) => batchReadsNudge(payload, { now, dir }));
  assert.deepEqual(hits.map(Boolean), [true, false]);
  const reversed = session(t);
  replay(reversed, [[0, read()], [3000, read()], [3000, read()]]);
  const late = [{ ...read(), tool_use_id: "a2" }, { ...read(), tool_use_id: "a1" }].map((payload) => batchReadsNudge(payload, { now, dir: reversed }));
  assert.deepEqual(late.map(Boolean), [true, false]);
  const dir2 = session(t);
  replay(dir2, [[0, read()], [3000, read()], [3000, read()]]);
  const second = [{ ...edit(), tool_use_id: "a1" }, { ...read(), tool_use_id: "a2" }].map((payload) => batchReadsNudge(payload, { now, dir: dir2 }));
  assert.deepEqual(second.map(Boolean), [false, false]);
});

test("a long log keeps the cadence and stays bounded", (t) => {
  const dir = session(t);
  const steps = Array.from({ length: 700 }, () => [3000, bash("git show HEAD")]);
  const hits = replay(dir, steps).flatMap((value, i) => (value ? [i] : []));
  assert.equal(hits.length, 233);
  assert.equal(hits.every((hit, i) => hit === 3 + 3 * i), true);
  assert.ok(statSync(join(dir, readdirSync(dir)[0])).size > 8192);
});

test("refuses a shared state directory and a planted log link", (t) => {
  const base = session(t);
  const open = join(base, "open");
  mkdirSync(open);
  chmodSync(open, 0o755);
  assert.equal(batchReadsNudge(read(), { dir: open }), null);
  assert.deepEqual(readdirSync(open), []);
  const dir = join(base, "private");
  const target = join(base, "victim");
  writeFileSync(target, "keep\n");
  assert.equal(batchReadsNudge(read(), { dir }), null);
  const [name] = readdirSync(dir);
  rmSync(join(dir, name));
  symlinkSync(target, join(dir, name));
  assert.throws(() => batchReadsNudge(read(), { dir }), /ELOOP/);
  assert.equal(readFileSync(target, "utf8"), "keep\n");
});
