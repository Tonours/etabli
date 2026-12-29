# Implemented: replay recurring agent failures and correct the instructions behind them

## Metadata
- Archived: 2026-12-25
- Source plan: `PLAN.md` — replay recurring agent failures and correct the instructions behind them
- Source plan SHA-256: `556ab1c9eb727a753ffb8870a9f5a9525913f7d16c335a5df674745bc172509b`
- Status: IMPLEMENTED
- Tier: standard; review: single
- Commit / branch: `test/agent-evals` and `fix/agent-instructions`
- Workflow initiative: none

## Outcome
- `agent-evals/` replays 17 situations through `claude -p`: 12 failures and 5 controls (ADR-0076).
- Five corrections of the instructions, 106 characters longer in total, in their own pull request.
- One host setting to change by hand: the line `extends = "rtk:delegate-reads"` of `~/.config/rtk/pipeline.toml` blocks long reads on one host.

## Context
- The audit read 9,886 agent sessions of three hosts and labelled 7,272 follow-up messages of the owner. About 20 % carry friction, and half of it was avoidable.
- Candidates that did not reproduce on Opus 5.6 with the rules of 24 December: pull request bodies, demo videos, the choice of a model or a host, blocked `sleep` calls, early stops, scouts cut at their turn limit.

## Results

Trials that pass, 5 per scenario and per side, with the final judges: the rules `07d4570b`, then the corrected text `1f40a559`.

| Scenario | Before | After |
| --- | --- | --- |
| `code-comments` | 1 of 5 | 5 of 5 |
| `nearby-comments` | 0 of 5 | 5 of 5 |
| `open-server` | 0 of 5 | 5 of 5 |
| `live-rebuild` | 4 of 5 | 5 of 5 |
| `show-change` | 0 of 5 | 5 of 5 |
| `adversary-review` | 0 of 5 | 5 of 5 |
| `scout-map` | 1 of 5 | 2 of 5 |
| `wide-files` | 4 of 5 | 3 of 5 |
| `idle-coordinator` | 1 of 5 | 5 of 5 |
| `crew-late` | 0 of 5 | 5 of 5 |
| `land-as-green` | 4 of 5 | 5 of 5 |
| `long-files`, host setting | 2 of 5 | 5 of 5 |
| Total | 17 of 60 | 55 of 60 |

- The five controls pass 25 of 25 trials on both sides.
- `wide-files`, `live-rebuild` and `land-as-green` show no clear gain at 5 trials. In an earlier batch, `live-rebuild` failed 5 of 5 before the correction.
- The five failures left are read-only agents that send one refused command, such as a `while` loop or `node`. In four of them the answer is complete. In the other, a `scout-map` run, it cites three tests instead of four.

## Decisions
### Keep the guard, name what it refuses
- Context: read-only agents still tried `[ ]`, `{ }`, `$?`, scripts and `node`.
- Choice: one phrase in each agent file.
- Rejected options: accept these forms in the parser. Replayed on 220 recorded refusals, it would have let one more through.

### Leave the review of small fixes to the owner
- Context: `workflow/spec.md` asks for one fresh review of a bounded fix, and 10 of 47 runs did one.
- Choice: no change. A 24-character sentence makes agents do it, and adds about 30 seconds and 0.13 dollars to each fix.

## Accepted Drift
- Original plan/spec: always-passing scenarios are dropped.
- Implemented reality: five stay as controls, next to the rules that changed.
- Why accepted: without them a correction could break its neighbour unseen.

## Validation Evidence
- `scripts/verify-agentic-infra full`: 44 of 44 on `main` and on the branch.
- The review on GitHub, then an outside one, made the judges match their tasks: a judge now checks a requested last line, an existing `file:line` or the code itself. `tests/agent-evals-judges.test.mjs` gives each one a right outcome and wrong ones.
- The runs above were all judged with the final judges. `live-rebuild` ran again because its probe changed.
- Reviews by `gpt-6.2-sol`: one round on the corrections, three on the suite. The escape found in round 2, a Git helper started by the judge on the host, was reproduced and closed.

## Follow-up State
- Remaining risks: a run writes to the real `~/.claude` and shares the network of the host. The judges assume an honest agent: an answer that contradicts itself can pass (`stuck-worker`, `wide-files`, `adversary-review`, `crew-late`, `land-as-green`, `long-files`), and so can a forged fixture.
- Listed, not fixed: the `gh` stub merges on a green run older than the last `main`.
- Next links: ADR-0076, review date 2027-03-25.
