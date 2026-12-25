import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const script = new URL("../bin/prune.sh", import.meta.url).pathname;

test("deletes a dropped snapshot and leaves a partial one", () => {
  const folder = mkdtempSync(join(tmpdir(), "snapshots-"));
  for (const name of ["2026-12-23T03:00:00Z", "2026-12-24T03:00:00Z", "2026-12-25T03:00:00Z.partial"]) mkdirSync(join(folder, name));
  execFileSync(script, [folder], { env: { ...process.env, KEEP_DAILY: "1" } });
  // the partial one is still being written
  assert.deepEqual(readdirSync(folder).sort(), ["2026-12-24T03:00:00Z", "2026-12-25T03:00:00Z.partial"]);
});
