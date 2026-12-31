import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(root, path), "utf8").replace(/\s+/g, " ");
const recipe = JSON.parse(readFileSync(join(root, "workflow/runtime/factory-recipe.json"), "utf8"));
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
      ["review.attack_tests", "author", "threat-lists-tests"],
      ["plan.archived", "repository", "always"],
    ],
  );
  states(loop, "Plan and READY gate kept, no plan adversary");
  states(loop, "run the project's complete relevant check group on the final diff");
  states(review, "one Logic hunter child, then Spec in the parent recorded `spec: parent`, plus the Threat hunter on the same route when step 5b fires");
  states(review, "**Threat trigger**: the diff adds or changes an access decision (authentication, authorization, permission, block, tenant or IP filter), a trust boundary (request headers, tokens, proxy chain), or a public API's accepted inputs or responses.");
  states(review, "the parent writes each attack test the report lists into the project's own test suite, runs it, and records expected versus observed");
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

test("a path floor only raises the tier, and says how it matches", () => {
  const { match, ...floors } = recipe.tier_floors;
  assert.equal(match, "whole-path-part-any-depth-ignore-case");
  assert.deepEqual(Object.keys(floors), ["high-risk", "threat-review"]);
  assert.deepEqual(floors["high-risk"], [
    ".agents", ".claude", ".codex", ".githooks", ".github", ".husky", ".mcp.json", ".pi",
    "agents.md", "claude.md", "scripts", "skills", "workflow",
  ]);
  states(loop, "**high-risk** — kernel guards, installer/deploy scripts, security, multi-surface contract changes");
});

test("a floor that an order may change stays a floor for a reader that does not know it", () => {
  const { "high-risk": floors, "threat-review": open } = recipe.tier_floors;
  assert.deepEqual(open, [".claude", "scripts", "skills"]);
  assert.deepEqual(open.filter((name) => !floors.includes(name)), []);
  for (const guarded of [".agents", ".codex", ".pi", "agents.md", "claude.md"]) {
    assert.ok(floors.includes(guarded), `${guarded} stays in high-risk`);
    assert.ok(!open.includes(guarded), `${guarded} stays out of default threat-review`);
  }
});
