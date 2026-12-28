import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(root, path), "utf8").replace(/\s+/g, " ");
const recipe = JSON.parse(read("workflow/runtime/factory-recipe.json"));
const loop = read("workflow/skills/implementation-loop.md");
const review = read("workflow/skills/review.md");
const adversary = read("workflow/skills/adversary.md");

// The contracts win. Each rule of the recipe names the sentence it encodes, so
// a contract edit that changes the rule fails here instead of drifting.
const states = (contract, sentence) =>
  assert.ok(contract.includes(sentence), `the contract no longer says: ${sentence}`);

test("a consumer can refuse a recipe it does not understand", () => {
  assert.deepEqual(Object.keys(recipe).sort(), ["schema_version", "tier_floors", "tiers"]);
  assert.equal(recipe.schema_version, 1);
});

test("only the standard tier runs in the factory", () => {
  assert.deepEqual(Object.keys(recipe.tiers), ["standard"]);
});

test("a standard run owes the evidence its contract asks for, each from its producer", () => {
  assert.deepEqual(
    recipe.tiers.standard.evidence.map(({ name, from, when }) => [name, from, when ?? "always"]),
    [
      ["plan.ready", "repository", "always"],
      ["checks.local", "author", "always"],
      ["checks.required", "github", "always"],
      ["review.logic", "reviewer", "always"],
      ["review.spec", "author", "always"],
      ["review.threat", "reviewer", "threat-trigger"],
      ["plan.archived", "repository", "always"],
    ],
  );
  states(loop, "Plan and READY gate kept, no plan adversary");
  states(loop, "run the project's complete relevant check group on the final diff");
  states(review, "one Logic hunter child, then Spec in the parent recorded `spec: parent`, plus the Threat hunter on the same route when step 5b fires");
  states(review, "**Threat trigger**");
  states(loop, "Then archive the final implemented plan");
});

test("a standard run gets two rounds from another family, or a labeled fallback", () => {
  const { review_rounds_max, reviewer_family } = recipe.tiers.standard;
  assert.equal(review_rounds_max, 2);
  states(loop, "Review budget: two rounds per run, at every tier.");
  assert.deepEqual(reviewer_family, {
    required: "other-than-author",
    when_all_unavailable: "same-family-labeled",
  });
  states(adversary, "standard → one fresh labeled `same-family` review");
});

test("a path floor names one lowercase path part and only raises the tier", () => {
  const parts = recipe.tier_floors.map((floor) => floor.path_part);
  assert.deepEqual(parts, [...new Set(parts)].sort());
  for (const floor of recipe.tier_floors) {
    assert.deepEqual(Object.keys(floor).sort(), ["path_part", "tier"]);
    assert.match(floor.path_part, /^[a-z0-9._-]+$/);
    assert.equal(floor.tier, "high-risk");
  }
  for (const judged of [".github", "agents.md", "claude.md", "scripts", "workflow"]) {
    assert.ok(parts.includes(judged), `${judged} has no floor`);
  }
});
