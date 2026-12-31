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
- Author families: (optional; incremental list, e.g. `anthropic (plan), zai (impl)`, used by cross-family review)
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
(Keep each slice bounded for small-model execution: 1–2 files, <= ~150 changed lines, interface-first order, exact target files/symbols, explicit out-of-slice bounds, and one focused happy+failure check; split broader work into sequential slices.)

### Slice 1 (`pending`)
- Goal:
- Files / symbols:
- Contract / invariants / out of slice:
- Check (happy + failure/edge):
- Rollback point:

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
- Plan adversary, high-risk only (model, `shasum -a 256 PLAN.md` at dispatch, verdict, deltas):
- Code review and, at high-risk, code-diff adversary (reviewers, rounds, verdicts):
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
