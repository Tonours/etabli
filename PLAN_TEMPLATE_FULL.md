# PLAN.md

Full template for broad, risky, UI-heavy, multi-surface or long-running work.
Keep it a restartable working contract, not a research essay. Delete sections
marked optional when they do not apply.

## Meta
- Subject:
- Type: bugfix | feature | refactor | migration | investigation
- Status: DRAFT | CHALLENGED | READY
- Branch:
- Source:
- Last revised:
- Archive: pending until implemented and validated

## Goal
What changes and why it matters, in 1-3 sentences.

## Workflow Contract
- Route:
- Role:
- Tier: small | standard | high-risk
- Execution: single | hybrid (plan: <sota>, impl: qwen4-local, advisory: <sota>) (optional; default `single`)
- Author families: (optional; incremental list, e.g. `anthropic (plan), qwen (impl)`, used by cross-family review)
- Budget (iterations/time/tools; token totals are telemetry, never a stop condition):
- Stop condition:
- Required evidence:

## Acceptance Criteria
One line each: `AC-n [product|process|judgment]: criterion`; a product AC adds `Proof: action, result[, side effect]`.
- [ ] AC-1:

## Problem
- Current behavior:
- Expected behavior:
- User impact:

## Repos
- Owner: this repo
- Satellite: none / `<repo-name>` — <what changes there>

## Scope
### In
-

(Risky? Name files/areas; required for READY.)

### Out
-

## Facts And Assumptions
### Observed Facts
- path:line or command → observed:

### Assumptions
- None / ...

## Context Map
- Product areas:
- Likely files / modules:
- Existing docs / source of truth:
- Commands discovered:

## Requirement Trace
| Requirement / source | Observed state | Gap / ambiguity | Decision | Step / expected evidence |
| --- | --- | --- | --- | --- |
| | | | | |

## Approach
- Input domain / bounds:
- Regression family; failing, valid and invalid neighbors:
- Why this approach over the alternatives:

## Product Dogfood (optional: user-facing, UI or browser work)
### User Flows
- Flow:
  - Entry point:
  - Actions:
  - Branches:
  - Side effects:
  - True end state:

### Scenario Matrix
| Scenario | Flow branch | Preconditions | Steps | Expected result | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- |

### Product Lens
- Primary users/personas:
- Paper cuts to check:
- Sharp paper cuts that should enter the fix loop:

### Browser/UI Evidence
- Observable surface:
- Artifacts:
- Evidence pack path / target hash / environment fingerprint:
- Execution provenance: parent_observed_execution | proxy_supported | blocked
- Blocked external legs:

## Steps
### Slice 1
- Goal:
- Files / areas:
- Checks:
- Rollback point:
- (In `hybrid` mode, specify exact `Files / symbols`, `Contract / invariants`, executable `Verify` command, and `Owner: qwen4-local | sota`.)
- (Bounded hybrid slice: state at most 3 files with `file:line` entries, one exact `Verify` command whose reproduction is deterministic with no open investigation, and no complex Git stack; the parent runs the mutation probe and the review. A `qwen4-local` slice also states a slice id; `Inputs` (every external value, tracked at the base or prepared inside the Verify or Holdout command, else `Owner: sota`); `Frozen` (public signatures and files with `file:line`); `Forbidden` (at least tests, fixtures, check files, files outside `Files / symbols`, and domain values or expected results not sourced in `Inputs`); `Stop if` (conditions that end the slice `blocked`); `Holdout` (a parent-held check outside the workspace, with its path and sha256); the parent fixes the base SHA, files, Verify, Holdout and the contract file outside the workspace before launch.)

## Checks
- command:
  - expected:
  - last run:
- Manual or UI check:
  - expected:
  - last run:

## Risks
- Risk:
  - Impact:
  - Mitigation:

## Decision Log
- YYYY-MM-DD:

## Review Changes
- Plan adversary, high-risk or standard hybrid (model, `shasum -a 256 PLAN.md` at dispatch, verdict, deltas):
- Code review and, at high-risk or standard hybrid, code-diff adversary (reviewers, rounds, verdicts):
- simplify: / quality: / mutation:

## Open Questions
- None / ...

## Ready Gate
- READY only when `workflow/spec.md` § Minimal READY gate holds.

## Notes / Handoff
Keep this current-state packet within 400 words; link detailed evidence. Preserve indispensable state and explain any necessary overrun; never silently truncate it.
- Current goal / phase:
- Owner decisions / constraints:
- Branch / SHA: include patch reference and relevant local changes.
- Criteria / open safety findings:
- Proved checks / evidence paths: use accessible references and note invalidated checks.
- Open findings / pending:
- Next action / do-not-redo:
