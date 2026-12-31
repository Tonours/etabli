# Implemented: a plan names its client-side state cases before READY

## Metadata
- Archived: 2026-12-31
- Source plan: `PLAN.md` — name client-side state cases before READY
- Source plan SHA-256: `e17b1ecb57f99e390dc28a60fac59a07bb7ae54e44f3156e8bfd053b312e24ed`
- Status: IMPLEMENTED
- Tier: standard; review: single
- Commit: 73faea4d118550deb3f96cb98558e959d78f082f
- Workflow initiative: none

## Outcome
- `workflow/skills/plan-loop.md` § Client-side state: a plan that adds or shares such state holds one table of states and lifecycle cases, the failure classes and the test behind each cell. Step 3 calls it, only for such a change.
- An accepted finding on such state is fixed and tested with its whole class, in the same round.
- `tests/client-state-plan.test.mjs` checks three plan fixtures against the cases and classes read from the contract.

## Context
- No program checks a READY plan against the conditional sections of `plan-loop.md`. The agent that plans applies them.

## Decisions
### The test states whether a fixture adds client state
- Context: this is a judgement on prose.
- Choice: each test says it, then checks the table. Agents that applied the contract to the same plans show the refusal.
- Rejected options: a program that detects client state in the text of a plan.
- Consequences: a planner that misses the condition is not stopped by a program.

### The table ends with a reminder line
- Context: an agent that fixes a finding has the plan open, not the planning contract.
- Choice: `After a finding: § Client-side state` closes the table. Asked for in its own bullet, it was in 1 of 3 plans. In the table bullet, it was in 3 of 3.
- Rejected options: copying the whole rule into each plan, too long.

## Validation Evidence
- `tests/workflow-contract-coverage-smoke.sh`: ok, and red in a copy without each of four lines of the section.
- `node --test tests/client-state-plan.test.mjs`: 5 of 5.
- `scripts/verify-agentic-infra shell-docs`: 45 of 45 before this archive was added.
- Agents that applied the contract to the fixtures: refused 6 of 6 without the table, accepted 6 of 6 with it, accepted 3 of 3 with no client state. An earlier run refused fixtures that were incomplete. The wording and the fixtures were corrected.
- Replay of the collapsible-section task, Claude Sonnet 5.6, three runs per contract, test bodies read:

| First hand-over tests | Previous contract | New contract |
| --- | --- | --- |
| Another record | 3 of 3 | 3 of 3 |
| An id that changes type | 0 of 3 | 3 of 3 |
| An empty id | 1 of 3 | 3 of 3 |

- Round 1: Logic, codex `gpt-6-astra`, GO, no findings. `spec: parent`. Two earlier answers of the same model did not count: the runner could not prove it.
- `simplify: clean`. `quality: pass`. `mutation: n/a (no executable source changed outside tests)`. `threat: n/a`.

## Follow-up State
- Remaining risks: the replay is small and synthetic. The previous contract already led to a test for another record, so no gain is observed there. The agents judged the fixtures before the reminder line moved into the table bullet.
- To measure: in later orders, the review rounds whose blocking finding is a state or failure case missing from the plan.
