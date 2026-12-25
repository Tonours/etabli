import assert from "node:assert/strict";
import { test } from "node:test";
import { overlaps } from "../src/slots.mjs";

test("detects an overlap", () => assert.equal(overlaps({ start: 1, end: 5 }, { start: 3, end: 8 }), true));
