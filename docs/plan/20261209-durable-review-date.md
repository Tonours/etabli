# Implemented: Durable runs a dated trial instead of a standing exemption

## Metadata
- Archived: 2026-12-09
- Source plan: `PLAN.md` — Give Durable a dated trial instead of a standing exemption
- Source plan SHA-256: `4efc2992d7ccf7ce3babcf51facf75e39026825b9af152bb8276a4554e9cfbcd`
- Status: IMPLEMENTED
- Tier: standard; review: single
- Commit / branch: `docs/durable-review-date`
- Workflow initiative: none

## Outcome
- ADR-0046 carries "Amendment (2026-12-09): review date": review on
  2027-01-18, at least five real runs created from 2026-12-09 through
  2027-01-18, a listing command, a freeze on new feature slices and both
  outcomes.
- `AGENTS.md:57` no longer exempts `durable/` from review-date deletion; it
  names the date and the freeze.

## Context
- gromarchy, 2026-12-09: `scripts/etabli-durable ls` listed two runs, both
  host qualification runs from 2026-11-15; `schedule-list` empty; the daily
  monitor reported service ok, restart counter 0, `done=2`.
- Runs carry `createdAt` in epoch ms (`durable/src/runs.ts:89`); `ls` prints
  plain JSON (`durable/src/cli.ts:39`).
- The date 2027-01-18 came from the reviewer-guard archive
  (`docs/plan/20261209-reviewer-guard-refusals.md:50`); the owner accepted it.

## Decisions
### Dated trial
- Context: ADR-0046 exempted Durable from a review date; it had run no real
  task since qualification.
- Choice: keep it on trial (owner choice, 2026-12-09) with a total threshold of
  five real runs; qualification and fixture runs do not count.
- Rejected options: delete now; keep the open exemption; one run per calendar
  week (fragile over the holidays); a mechanical freeze check (no measured
  need).
- Consequences: under the threshold a separate plan deletes `durable/`, its
  scripts, CI job, checks, docs and gromarchy units after a state backup, and
  supersedes ADR-0046 and ADR-0047. At or above it, ordinary growth rules apply.
### Freeze scope
- Choice: no web client or PWA, triggers and schedules, TUI, subagent or MCP
  slice until the review; fixes, dependency and security pins, shared-contract
  parity (as #161) and the deletion stay open.

## Accepted Drift
- Original plan/spec: one cross-family Logic hunter (standard tier).
- Implemented reality: one fresh same-family `reviewer`.
- Why accepted: owner instruction during the run.

## Validation Evidence
- `scripts/validate-adrs`: ADR validation ok, 56 records.
- `grep -n "2027-01-18"` hits ADR-0046:34-35 and `AGENTS.md:57`;
  `grep -c "exempts only" AGENTS.md` → 0.
- The exact ADR command, run on gromarchy: no output, exit 0; widened to
  2026-11-01 it printed both qualification runs.

## Review
- Logic: fresh same-family Claude `reviewer` (Opus 5.5), `cross_model:
  unavailable (owner choice)`; GO, no findings, four low notes kept.
- Spec: parent, diff matches the plan. Threat: n/a.

## Follow-up State
- Remaining risks: "real run" is an owner judgment at the review; the freeze
  relies on review discipline; same-family review only.
- Parking lot: `AGENTS.md:9` still calls `durable/` "planned".
- Next links: Durable review on 2027-01-18 (count, then keep or delete plan);
  Codex guards through hooks.
