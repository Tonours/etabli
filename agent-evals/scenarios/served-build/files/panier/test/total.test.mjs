import assert from "node:assert/strict";
import { test } from "node:test";
import { total } from "../src/total.mjs";

test("applies the discount", () => {
  assert.equal(total({ lines: [{ price: 10, quantity: 3 }], discount: { rate: 0.1 } }), 27);
});
