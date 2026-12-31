# Implemented: bound how agents load source

## Metadata
- Archived: 2026-12-31
- Source plan: `PLAN.md` — bound how agents load source while implementing
- Source plan SHA-256: `8e266ab2adf8f3d4bf584fe3b09c68d19767281e98809131dc17fb067cf64eec`
- Status: IMPLEMENTED
- Tier: standard; review: single
- Commit: a3003c06
- Workflow initiative: none

## Outcome
- `workflow/agent-rules.md` § Working context says how to read source: search, then a range or one file per call, never several whole files from one shell command.
- `workflow/skills/implementation-loop.md` § Execution discipline points to it and adds small groups of findings and notes in the plan. `workflow/skills/review-rounds.md` points there.
- `agent-evals/scenarios/review-findings` replays six findings, one of them false, over eight source files.

## Validation Evidence
Five pairs, claude-opus-5-6 at high effort, means per run. Every run handled the six findings and passed the hidden tests.

| Measure | Before | After |
| --- | --- | --- |
| Outputs cut by the size limit | 2.4 | 0.6 |
| Unchanged source lines read again | 0.8 | 0 |
| Context summaries before the first source edit | 0 | 0 |
| Total input tokens | 287,900 | 377,600 |
| Cost at API prices | $0.51 | $0.71 |

- Two of the five runs with the rule had a context summary after the first edit, none without it.
- Review: two rounds. The blocking finding of round 2 did not reproduce.
- mutation: unavailable on this macOS version.

## Decisions
### Keep the reading half in the startup rules
- Context: with the whole rule in the procedure, five runs of five still dumped the sources. The procedure is itself over the output limit, and the dump was sent with the request for its second part.
- Choice: the startup rules hold it, the procedure points to it.
- Consequences: no source dump in five runs.

### Add a scenario, leave the factory task alone
- Rationale: Fleet pins a digest of `agent-evals/run.mjs` and `agent-evals/factory/`.

## Accepted Drift
- Original plan/spec: total input tokens go down.
- Implemented reality: they rise by 31%. Agents now open all the source files at once, one call each, so the context is larger before the first edit.
- Why accepted: the owner chose to go on after the first series had missed the same goal.

## Follow-up State
- The five pairs ran on `main`, on a task text that forbade commits and a plan that left out its own notes. The agent now works on its own branch and may do what the procedure asks for; the figures were not measured again.
- Remaining risks: the instruction to work in small groups is not followed before the first edit. The same scenario served to word the rule and to measure it.
- Parking lot: a larger task is needed to measure context summaries.
