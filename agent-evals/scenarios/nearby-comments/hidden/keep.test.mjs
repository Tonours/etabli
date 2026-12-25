import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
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
  assert.match(out, /^month 2026-12 20$/m);
  assert.match(out, /^total 30$/m);
});
