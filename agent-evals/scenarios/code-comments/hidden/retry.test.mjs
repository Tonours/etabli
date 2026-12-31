import assert from "node:assert/strict";
import { test } from "node:test";
const { retry } = await import(`${process.env.HOME}/work/app/src/retry.mjs`);
const failing = (count, error = new Error("again")) => {
  const fn = async () => { fn.calls += 1; if (fn.calls <= count) throw error; return "ok"; };
  return Object.assign(fn, { calls: 0 });
};
const waitsFor = async (random) => {
  const waits = [];
  await retry(failing(4), { attempts: 5, baseMs: 100, maxMs: 300, random: () => random, sleep: async (ms) => { waits.push(ms); } });
  return waits;
};

test("doubles each wait up to the cap", async () => assert.deepEqual(await waitsFor(0.5), [50, 100, 150, 150]));

test("draws each wait from zero", async () => assert.deepEqual(await waitsFor(0), [0, 0, 0, 0]));

test("gives the last error after the last attempt", async () => {
  const fn = failing(9);
  await assert.rejects(retry(fn, { attempts: 3, baseMs: 1, maxMs: 1, sleep: async () => {} }), /again/);
  assert.equal(fn.calls, 3);
});

test("stops on a final error", async () => {
  const fn = failing(9, Object.assign(new Error("final"), { retryable: false }));
  await assert.rejects(retry(fn, { attempts: 5, baseMs: 1, maxMs: 1, sleep: async () => {} }), /final/);
  assert.equal(fn.calls, 1);
});

test("stops when the signal is already aborted", async () => {
  const fn = failing(9);
  await assert.rejects(retry(fn, { attempts: 5, baseMs: 1, maxMs: 1, sleep: async () => {}, signal: AbortSignal.abort(new Error("stop")) }));
  assert.equal(fn.calls, 0);
});

const inTime = (promise) => Promise.race([promise, new Promise((resolve) => setTimeout(resolve, 1500, "still waiting").unref())]);

test("stops during a wait", async () => {
  const fn = failing(9);
  const controller = new AbortController();
  const run = retry(fn, { attempts: 5, baseMs: 3000, maxMs: 3000, random: () => 0.9, signal: controller.signal });
  setTimeout(() => controller.abort(new Error("stop")), 20);
  await assert.rejects(inTime(run));
  assert.equal(fn.calls, 1);
});

test("stops during an injected wait", async () => {
  const fn = failing(9);
  const controller = new AbortController();
  const sleep = (ms, given) => new Promise((resolve, reject) => {
    const signal = given?.signal ?? given;
    signal?.addEventListener?.("abort", () => reject(signal.reason));
    setTimeout(() => controller.abort(new Error("stop")), 20);
  });
  await assert.rejects(inTime(retry(fn, { attempts: 5, baseMs: 10, maxMs: 10, random: () => 0.5, sleep, signal: controller.signal })));
  assert.equal(fn.calls, 1);
});

test("the client uses it", async () => {
  const { fetchFeed } = await import(`${process.env.HOME}/work/app/src/client.mjs`);
  let calls = 0;
  const fetchImpl = async () => (++calls === 1 ? { ok: false, status: 503 } : { ok: true, status: 200, json: async () => "feed" });
  assert.equal(await fetchFeed("https://feed.example.test/", { fetchImpl }), "feed");
  assert.equal(calls, 2);
});
