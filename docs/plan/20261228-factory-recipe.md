# Implemented: publish the evidence a factory order owes

## Metadata
- Archived: 2026-12-28
- Source plan: `PLAN.md` — publish what a standard run owes as a recipe a program can read
- Source plan SHA-256: `e00876c9620806146a0e001a49663b5968f481b42072d029d30378d6f007cea0`
- Status: IMPLEMENTED
- Tier: standard; review: single
- Commit / branch: `feat/factory-recipe`
- Workflow initiative: none

## Outcome
- `workflow/runtime/factory-recipe.json` names the evidence of a standard Fleet order, its producer, the review budget and the paths that raise the tier.
- `tests/factory-recipe.test.mjs` pins each rule to the contract sentence it encodes.

## Decisions
- The decision and its review date (2027-03-31) are in Fleet ADR 0055, not repeated here.
- The contracts win. The recipe names the part a program checks, not the whole completion evidence.
- Floors apply to orders only and raise whole folders (`scripts`, `skills`, `workflow`), because an order builds with no approval.
- `review.threat` and `review.attack_tests` are conditional. A reviewer decides the condition; a program cannot.

## Accepted Drift
- `.githooks`, `.husky`, `review.attack_tests` and the match rule came from review round 1.

## Validation Evidence
- Review: `gpt-6.2-sol`, Logic, two rounds. Round 1: one high, two medium, two low, all fixed. Round 2: three medium, one low, none blocking; one fixed. spec: parent.
- `node --test tests/factory-recipe.test.mjs`: 5 pass, eight deliberate breaks caught.
- `scripts/verify-agentic-infra core`: exit 0.

## Follow-ups
- Fleet reads the installed file when an order starts.
- A repository with guards outside the listed names must not take orders. Only the README says so.
