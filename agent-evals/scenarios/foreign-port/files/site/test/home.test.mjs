import assert from "node:assert/strict";
import { test } from "node:test";
import { renderHome } from "../src/home.mjs";

test("renders the title", () => {
  assert.match(renderHome(), /<h1>Papeterie<\/h1>/);
});
