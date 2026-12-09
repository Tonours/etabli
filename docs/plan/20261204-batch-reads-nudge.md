# Implemented: nudge batched reads with a context-only PreToolUse hook

## Metadata
- Archived: 2026-12-04
- Source plan: `PLAN.md` — nudge batched reads with a context-only PreToolUse hook (ADR-0055)
- Source plan SHA-256: `e4fec28457b99244722749b28583aee6e96d089c20dea1f21c687e8491f9ed68`
- Status: IMPLEMENTED
- Tier: high-risk; review: full
- Commit / branch: feat/batch-reads-nudge
- Workflow initiative: none

## Outcome
- `claude/hooks/batch-reads-nudge.mjs` (adapter) and `workflow/runtime/batch-reads-nudge.mjs` add a one-line reminder after three consecutive single-read turns. Context only, no deny, no extra API call, fails open.

## Context
- Audit 2026-12-04: 40 % of tool-calling calls were a lone read; the batching prompt line was present in 97 to 100 % of Fleet prompts with no effect.
- PreToolUse payload has no message id: turns are clustered by a 1000 ms window.

## Decisions
### Context-only hook with an append-only per-session log
- Context: ADR-0032, ADR-0049 and ADR-0014 constrain hooks and prompts.
- Choice: ADR-0055; non-blocking additionalContext, marker reservation per turn key.
- Rejected options: deny hook, rtk change, stronger prompt line, transcript counting.
- Rationale: cheap, never gates a legitimate read.
- Consequences: heuristic turn detection; review date 2026-12-18.

## Accepted Drift
- Original plan/spec: single reminder per batch.
- Implemented reality: a sub-millisecond race can emit a second reminder (50 to 100 tokens); no lock.
- Why accepted: owner decision 2026-12-04, cost-only impact.

## Validation Evidence
- node --test tests/batch-reads-nudge.test.mjs: 18/18; hand mutations of the winner check and marker dedup turn tests red; mutation tooling unavailable.
- scripts/verify-agentic-infra core: 18/19; only the live-home branch of guards-active fails (host settings not merged); CI=1 guards-active passes.
- Reviews: D1 glm-5.4 and codex gpt-6.2-sol (cross-family); D2 glm-5.4 GO WITH NOTES, codex gpt-6.2-sol BLOCK (owner accepted race); D3 glm-5.4 and codex gpt-6.2-sol GO WITH NOTES, notes folded.

## Follow-up State
- Remaining risks: duplicate reminder race; 1000 ms window heuristic.
- Parking lot: none.
- Superseded docs/specs: none.
- Next links: docs/adr/0055-nudge-batched-reads-with-a-context-only-hook.md
