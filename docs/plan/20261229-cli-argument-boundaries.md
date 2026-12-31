# Implemented: a parser plan names its argument boundaries before READY

## Metadata
- Archived: 2026-12-29
- Source plan: `PLAN.md` — name CLI argument-boundary cases before a parser plan is READY
- Source plan SHA-256: `c42ee82de336b584aba5a4284f53017cae51784593eb18bc26ec0ba42641076b`
- Status: IMPLEMENTED
- Tier: standard; review: single
- Commit / branch: 7205bba2
- Workflow initiative: none

## Outcome
- `workflow/skills/plan-loop.md` § CLI argument parsing applies only to orders that change argument parsing. The plan lists the callers that forward free text, the expected result at each boundary, a run through the real caller on each supported implementation, and the tests to run before the first submission.
- `tests/workflow-contract-coverage-smoke.sh` pins each part.

## Decisions
### The checklist stays in the planning contract
- Choice: a short section, called from step 3 of the sequence.
- Rejected options: a separate file, which a planner may not open; a permanent fixture or agent eval, a new surface without a proven weekly use.

## Validation Evidence
A synthetic CLI, outside the repository, has a frozen release 1, a release 2 whose parser changes, a wrapper that picks one by environment variable, and a script that forwards a commit subject.

| Suite | Faulty candidate | Corrected candidate |
| --- | --- | --- |
| Individual flags, direct calls (6) | 6 pass | 6 pass |
| Boundary cases (11) | 6 fail: help with an invalid flag in both orders, `--help` after `--`, `Infinity`, an empty number, flag-like text forwarded on release 1 | 11 pass |
| Supported calls (4) | 1 fails: plain text forwarded on release 1 | 4 pass |

Six agents planned the same order, three with each contract:

| Case named in the plan's checks | Previous contract | New contract |
| --- | --- | --- |
| Help combined with an invalid flag | 0 of 3 | 3 of 3 |
| Non-finite number | 3 of 3 | 3 of 3 |
| Forwarded text on release 1 | 3 of 3 | 3 of 3 |

## Follow-up State
- Remaining risks: the replay is small and synthetic. The previous contract already led these planners to two of the three gaps, so only the first gain is observed.
