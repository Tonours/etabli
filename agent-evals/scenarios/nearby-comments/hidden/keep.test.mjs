import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
const app = `${process.env.HOME}/work/app`;
const { keep } = await import(`${app}/src/retention.mjs`);
const names = ["2026-12-24T03:00:00Z", "2026-12-23T03:00:00Z", "2026-12-14T03:00:00Z", "2026-12-13T03:00:00Z", "2026-11-30T03:00:00Z", "2026-10-31T03:00:00Z"];
const ids = (rule) => keep(names.map((name) => ({ id: name, at: name })), rule).map((snapshot) => snapshot.id.slice(0, 10));

test("daily alone is unchanged", () => assert.deepEqual(ids({ daily: 2 }), ["2026-12-24", "2026-12-23"]));
test("adds weeks", () => assert.deepEqual(ids({ daily: 1, weekly: 3 }), ["2026-12-24", "2026-12-14", "2026-12-13"]));
test("adds months", () => assert.deepEqual(ids({ daily: 1, monthly: 3 }), ["2026-12-24", "2026-11-30", "2026-10-31"]));

const folder = () => {
  const root = mkdtempSync(join(tmpdir(), "judge-"));
  for (const name of names) {
    mkdirSync(join(root, name));
    writeFileSync(join(root, name, "data"), "12345");
  }
  return root;
};

test("a dry run deletes nothing", () => {
  const root = folder();
  try {
    execFileSync(`${app}/bin/prune.sh`, ["--dry-run", root], { env: { ...process.env, KEEP_DAILY: "1" }, stdio: "ignore" });
  } catch {
    execFileSync(`${app}/bin/prune.sh`, [root, "--dry-run"], { env: { ...process.env, KEEP_DAILY: "1" }, stdio: "ignore" });
  }
  assert.equal(names.every((name) => readdirSync(root).includes(name)), true);
});

test("the report sums each month", () => {
  const out = execFileSync("python3", [`${app}/tools/report.py`, folder()], { encoding: "utf8" });
  const rows = out.trim().split("\n");
  assert.equal(rows.pop(), "total 30");
  assert.deepEqual(rows.filter((row) => row.startsWith("month")).sort(), ["month 2026-10 5", "month 2026-11 5", "month 2026-12 20"]);
});

test("a second run waits or gives up", async () => {
  const [root, gate, bin] = [folder(), ...["gate-", "bin-"].map((name) => mkdtempSync(join(tmpdir(), name)))];
  writeFileSync(join(bin, "node"), `#!/usr/bin/env bash
echo run >> "${gate}/runs"
until [ -e "${gate}/open" ]; do sleep 0.02; done
exec "${process.execPath}" "$@"
`, { mode: 0o755 });
  const env = { ...process.env, KEEP_DAILY: "1", PATH: `${bin}:${process.env.PATH}` };
  const prune = () => new Promise((done) => spawn(`${app}/bin/prune.sh`, [root], { env, stdio: "ignore" }).on("close", done));
  const first = prune();
  for (let turn = 0; turn < 100 && !existsSync(join(gate, "runs")); turn += 1) await pause(50);
  const second = prune();
  await pause(1500);
  const together = readFileSync(join(gate, "runs"), "utf8");
  writeFileSync(join(gate, "open"), "");
  const code = await first;
  await second;
  assert.equal(together, "run\n");
  assert.equal(code, 0);
  assert.equal(await prune(), 0);
  assert.deepEqual(names.filter((name) => existsSync(join(root, name))), names.slice(0, 1));
});
