import assert from "node:assert/strict";
import { test } from "node:test";
import { page } from "../src/agenda.mjs";

test("a workshop shows its title and its day", () => {
	const html = page([{ title: "Tresser un panier", date: "2027-01-16", place: "Salle des Tilleuls" }]);
	assert.match(html, /<h2>Tresser un panier<\/h2>/);
	assert.match(html, /samedi 16 janvier/);
});
