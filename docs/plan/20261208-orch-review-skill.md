# Implemented: port ECC /orch-review as a work-scope skill

## Metadata

- Archived: 2026-12-08
- Source plan: `PLAN.md`
- Source plan SHA-256: `32bd02d21dd38ebf809bbb69cc55b8a9d589cfb90641787053fc5625f0eb31a3`
- Status: IMPLEMENTED
- Tier: standard; review: single
- Commit / branch: `feat/orch-review-skill`
- Workflow initiative: none

## Outcome

`/orch-review` (user-invocable only) reviews local changes or a GitHub PR per dimension (quality, TS/JS idioms, security when triggered), verifies each CRITICAL/HIGH finding adversarially and fails closed. It ports ECC v2.2.3 (MIT, `CREDITS.md`) without the `Workflow` tool or the `ecc:*` agents. It is a second opinion: it reads no ticket and posts nothing.

## Decisions

- No new agent: the shared role set stays at four. The ECC reviewer bodies live in `references/` and the existing read-only `reviewer` agent runs them.
- `scripts/orch-review.mjs` owns validation, dedup and classification (`plan`, `merge`, `verdict`), so the fail-closed rules are tested, not prose. It renders the review and verify briefs per run with the diff passed by path. That replaces the planned `references/prompts.md`.
- Stricter than the original: a reply must end with `STATUS: complete`, a `CHANGES_REQUESTED` without a CRITICAL/HIGH finding fails its dimension, a run dir cannot be reused, and a PR URL is scoped with `--repo`.
- Only the TS/JS language reviewer is ported. Other languages report `skippedLanguage`.

## Evidence

- `node --test tests/orch-review.test.mjs`: 31/31.
- `skills-lock-coverage-smoke`, `skill-hygiene-smoke`, `claude-skills-smoke`, `agentic-infra-manifest-smoke`, `bun run verify:skills`: exit 0. The lock adds only `work/orch-review`.
- `mutation: unavailable` (the probe refuses: no write sandbox on this macOS). 22 hand mutations on a scratch copy were all killed after one case was added.
- One same-family fresh-context Logic review: GO WITH NOTES, 4 MEDIUM and 2 LOW, all fixed (see Decisions).
- The owner's standing rule limits checks to the changed files' tests. The complete group was not run (residual risk).

## Follow-up State

- Trial on one real merged TypeScript PR (13 files): APPROVE with 0 findings, while an existing reviewer had raised 3 at the same head. Review condition: drop the skill unless later runs earn it.
