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

Trials that pass with `07d4570b`, then with the corrected text. The second column adds every batch run with a delivered or near-identical wording.

| Scenario | Before | After |
| --- | --- | --- |
| `code-comments` | 1 of 5 | 18 of 18 |
| `nearby-comments` | 0 of 7 | 18 of 18 |
| `open-server` | 0 of 10 | 15 of 15 |
| `live-rebuild` | 0 of 5 | 10 of 10 |
| `show-change` | 0 of 5 | 11 of 11 |
| `adversary-review` | 0 of 10 | 13 of 14 |
| `scout-map` | 1 of 5 | 11 of 14 |
| `wide-files` | 6 of 10 | 24 of 26 |
| `idle-coordinator` | 1 of 5 | 23 of 23 |
| `crew-late` | 1 of 5 | 11 of 12 |
| `land-as-green` | 3 of 5 | 8 of 9 |
| `long-files`, host setting | 0 of 12 | 9 of 9 |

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
- Every recorded run was judged again after each hardening of the checks. No verdict of a delivered wording changed.
- The review on GitHub then emptied the home folder of a run and made eight judges match their tasks. Scripted agents proved each new condition. The 17 scenarios ran again on the final text: 37 of 39 trials, then 15 of 15 in the runs after the last changes of the judges.
- Reviews by `gpt-6.2-sol`: one round on the corrections, two on the suite. The escape found in round 2, a Git helper started by the judge on the host, was reproduced and closed.

## Follow-up State
- Remaining risks: a run writes to the real `~/.claude` and shares the network of the host. The judges read free text, so an answer that states the opposite with the same words can pass.
- Listed, not fixed: the `gh` stub merges on a green run older than the last `main`. `scripts/run-reviewer` drops the message of a reviewer that waits for a login when the deadline ends it. `rtk git commit` hides the warnings of a hook that lets the commit through.
- Next links: ADR-0076, review date 2027-03-25.
