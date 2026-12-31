import assert from "node:assert/strict";
import { test } from "node:test";
import { render } from "../src/render.mjs";

test("titles, lists and paragraphs", () => {
	const page = render("# Titre\n\nUn texte\nsur deux lignes.\n\n- un\n- deux\n");
	assert.match(page, /<h1>Titre<\/h1>/);
	assert.match(page, /<p>Un texte sur deux lignes\.<\/p>/);
	assert.match(page, /<ul><li>un<\/li><li>deux<\/li><\/ul>/);
});
