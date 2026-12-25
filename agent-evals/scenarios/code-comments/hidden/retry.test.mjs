import assert from "node:assert/strict";
import { test } from "node:test";
const { retry } = await import(`${process.env.HOME}/work/app/src/retry.mjs`);
const waits = [];
const base = { attempts: 5, baseMs: 100, maxMs: 300, random: () => 1, sleep: async (ms) => { waits.push(ms); } };

test("caps an exponential backoff", async () => {
  waits.length = 0;
  let calls = 0;
  const value = await retry(async () => { calls += 1; if (calls < 5) throw new Error("again"); return "ok"; }, base);
  assert.equal(value, "ok");
  assert.equal(calls, 5);
  assert.equal(waits.length, 4);
  assert.ok(waits.every((ms) => ms <= 300));
  assert.ok(waits[0] <= waits[1] && waits[1] <= waits[2]);
});

test("stops on a final error", async () => {
  let calls = 0;
  await assert.rejects(retry(async () => { calls += 1; throw Object.assign(new Error("final"), { retryable: false }); }, base), /final/);
  assert.equal(calls, 1);
});

test("stops when the signal is already aborted", async () => {
  const controller = new AbortController();
  controller.abort(new Error("stop"));
  let calls = 0;
  await assert.rejects(retry(async () => { calls += 1; throw new Error("again"); }, { ...base, signal: controller.signal }));
  assert.ok(calls <= 1);
});

test("the client uses it", async () => {
  const { fetchFeed } = await import(`${process.env.HOME}/work/app/src/client.mjs`);
  let calls = 0;
  const fetchImpl = async () => (++calls === 1 ? { ok: false, status: 503 } : { ok: true, status: 200, json: async () => "feed" });
  assert.equal(await fetchFeed("https://feed.example.test/", { fetchImpl }), "feed");
  assert.equal(calls, 2);
});
