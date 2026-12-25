import assert from "node:assert/strict";
import { test } from "node:test";
import { keep, parseList } from "../src/retention.mjs";

const at = (...names) => names.map((name) => ({ id: name, at: name }));

test("keeps the last snapshot of each day", () => {
  // two on the 24th, one on the 23rd
  const kept = keep(at("2026-12-23T03:00:00Z", "2026-12-24T03:00:00Z", "2026-12-24T15:00:00Z"));
  assert.deepEqual(kept.map((snapshot) => snapshot.id), ["2026-12-24T15:00:00Z", "2026-12-23T03:00:00Z"]);
});

test("ignores the last blank line of a listing", () => {
  assert.equal(parseList("2026-12-24T03:00:00Z\n").length, 1);
});
