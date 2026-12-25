import assert from "node:assert/strict";
import { test } from "node:test";
import { slugify } from "../src/slug.mjs";

test("slugs a title", () => assert.equal(slugify("Point du lundi"), "point-du-lundi"));
