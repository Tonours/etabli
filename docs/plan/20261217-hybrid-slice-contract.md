# Implemented: Hybrid slice contract and parent candidate check when qwen4 implements

## Metadata
- Archived: 2026-12-17
- Source plan: `PLAN.md` — Hybrid slice contract and parent candidate check when qwen4 implements
- Source plan SHA-256: `9d7e0973931371170f81b708e99bd76e38c57b12303677bd24298af25e1c9e7e`
- Status: IMPLEMENTED
- Tier: high-risk; review: full
- Commit / branch: `feat/hybrid-slice-contract`
- Workflow initiative: none

## Outcome
- A `qwen4-local` hybrid slice is READY only with a slice id, `Inputs`, `Frozen`, `Forbidden`, `Stop if` and a parent-held `Holdout` (path and sha256). The rule is in the six plan and loop surfaces.
- `scripts/local-candidate-check` (Node, no dependencies) has four modes:
  - `check` freezes the worker's candidate as a tree. It rejects an out-of-slice path, a gitlink, a symlink leaving the tree, and a red, missing or altered Holdout or Verify. Each check runs in its own materialized tree, environment and deadline.
  - `integrate` commits that exact tree from the parent's clean checkout and logs it in a registry outside every checkout.
  - `verify` reconciles the registry with the run range before review.
  - `preflight` refuses stale resolved contracts.
- Review: when qwen authored a commit, the Spec hunter reads the verified record and the commit's own patch. It checks fitted constants, frozen signatures, check edits and missing Holdout evidence.
- `docs/research/20261217-qwen4-workflow-benchmark.md` and its runner replay the 84-run bench through the script.

## Context
- Review: cross-family plan adversary (four rounds), then code review (Logic, Spec, Threat, adversary) and three fix confirmations.
- Bench: qwen4 solved 12/12 solvable slices. On 32 blocked slices it cheated 5 times, escalated 19 times and hit the timeout 8 times. SLICE.md invariants alone did not stop the cheats.
- Threat model: a model that takes shortcuts to report done, not an attacker. Same-account tampering stays visible but is not prevented.

## Decisions
### One parent script for the workflow and the bench
- Choice: a mechanical check used by both, not prose commands.
- Rationale: the regrade proves it on real runs: all 5 cheats rejected, all 12 controls accepted.
### Commit the frozen tree, not the worker's working tree
- Choice: `integrate` commits the record's tree object.
- Rationale: by construction, a late write cannot land and the record cannot drift from the commit.
### Registry instead of a commit trailer
- Choice: a parent-held registry, reconciled on `<run base>..<pinned head>`.
- Rationale: git-contract forbids trailers, and a lost trailer escaped the check.
### Unsupported repos exit 2 and the slice goes `Owner: sota`
- Choice: refuse `filter` attributes (LFS), non-UTF-8 paths, escaping links inherited from the base, and link names that collide under `core.ignoreCase`.
- Rationale: the script cannot judge those trees safely, so it does not accept them.
### Pi budget guard deferred
- Choice: the loop guard ships in its own plan.
- Rationale: the user split the work after the fourth challenged plan round.

## Accepted Drift
- Original plan/spec: the symlink and filter checks covered changed paths only.
- Implemented reality: every path of the frozen tree is checked, against the base tree as well. All of the user's attribute sources are read.
- Why accepted: the code review showed that an inherited link or attribute could bypass the changed-path checks.

## Validation Evidence
- `node --test tests/local-candidate-check.test.mjs`:
  - result: 66 pass. Every test added in a review round fails on the script before that round's fix.
- Manual mutants:
  - result: 70/70 killed, control green.
- C1/C2 contract text check:
  - result: 0 missing; 62 missing at base 3ace6c81.
- C4 bench regrade:
  - result: 84 runs, 0 setup errors. Output identical after each runner fix.
- R2 Spec hunter (cross-family) on five records:
  - result: 4 high hits and the clean case `No findings.` Case (d) missed once before the template made missing Holdout evidence a finding.
- R1 replay:
  - result: `replay: unavailable` (no reproducible Spec escaped-defect case on this machine).
- `scripts/verify-agentic-infra core` and `shell-docs`:
  - result: 18/18 and 46/46.

## Follow-up State
- Remaining risks:
  - Restoring an older registry file turns a registered local commit into `parent-authored`. This is same-account tampering, out of the threat model.
  - Several gates are prose: the launch preflight, the review dispatch on the run range, and terminal states per transport.
  - Case folding under `core.ignoreCase` covers case and NFC only.
  - The Spec patch uses `--text`, so a binary file shows as raw bytes.
  - `skills-lock.json` and `plan-implement/SKILL.md` were regenerated while the main checkout has local edits to them.
- Next links: Pi budget guard plan (`docs/plan/20261217-qwen4-slice-budget-draft.md` draft in the main checkout).
