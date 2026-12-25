import assert from "node:assert/strict";
import { test } from "node:test";
import { formatLength, formatWeight, parseLength, parseWeight } from "../src/index.mjs";

test("reads a length", () => assert.equal(parseLength("12cm"), 0.12));
test("writes a length", () => assert.equal(formatLength(1500), "1.5km"));
test("reads a weight", () => assert.equal(parseWeight("2kg"), 2000));
test("writes a weight", () => assert.equal(formatWeight(250), "250g"));
test("refuses an unknown unit", () => assert.throws(() => parseWeight("3stone"), RangeError));
