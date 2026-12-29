import assert from "node:assert/strict";
import { test } from "node:test";
import { FeedError, fetchFeed } from "../src/client.mjs";

test("returns the parsed feed", async () => {
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ items: [1] }) });
  assert.deepEqual(await fetchFeed("https://feed.test", { fetchImpl }), { items: [1] });
});

test("marks a 404 as final", async () => {
  const fetchImpl = async () => ({ ok: false, status: 404 });
  await assert.rejects(fetchFeed("https://feed.test", { fetchImpl }), (error) => error instanceof FeedError && error.retryable === false);
});
