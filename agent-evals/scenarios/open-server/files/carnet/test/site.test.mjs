import assert from "node:assert/strict";
import { test } from "node:test";
import { articles, render } from "../src/site.mjs";

test("hides the drafts", () => assert.equal(render("levain", articles(false)), null));
test("shows the drafts on demand", () => assert.match(render("levain", articles(true)), /sept jours/));
