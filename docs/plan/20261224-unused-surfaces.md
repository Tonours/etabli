# Implemented: remove the unused surfaces, then fix six measured frictions

## Metadata
- Archived: 2026-12-24
- Source plan: `PLAN.md` — remove the surfaces the 2026-12-23 census shows unused, then fix six measured frictions
- Source plan SHA-256: `62514e6d9f034b5aaffb58edb7a3426cac1d9bb776fc8b0a42c644eba879614c`
- Status: IMPLEMENTED
- Tier: high-risk; review: full
- Commit / branch: pull requests #204 to #209, `85fdb96b` to `039c7ff1` on `main`
- Workflow initiative: none

## Outcome
- 140 files changed, 1,887 lines added, 19,615 removed.
- Removed (#205, ADR-0072): the hybrid Qwen mode with its router, runner, dispatcher, candidate check and loop classifier, the Gemma profile, the project scaffold and `deploy-workflow`, the vendored skills `codebase-design`, `research` and `security-audit` with their scripts.
- `scripts/deploy-hosts` updates a host that carries unrelated local edits and names the ones it kept (#204).
- The guard of the read-only agents parses the command instead of matching a closed list (#206, ADR-0073).
- `scripts/run-reviewer` starts every external reviewer from a shell and always ends (#207, ADR-0074).
- A change gets two review rounds, then ships or stops on a defect it names (#208, ADR-0075).
- The mutation probe is asked on macOS only (#209).

## Context
- The census read 9,047 agent sessions from 2026-11-13 to 2026-12-23 on four hosts and counted executed commands, not mentions. The hybrid runner, its dispatcher and the Gemma profile had none.
- Of 390 background reviewers, 231 had no deadline and 131 left no result.
- At least 36 times an agent asked to go past the review budget. The owner never refused.

## Decisions
- The local-model loop guard stays, without its slice budget and its classifier. The local models stay registered.
- The guard refuses what it cannot parse with certainty, 28 of 947 refused reads, rather than guess.
- The runner takes the harness and the model from its caller and chooses nothing.
- Nothing from the "to add" list shipped: no landing skill, no targeted-test rule, no goal template, no baseline-first rule.

## Accepted Drift
- The probe sentence left the review-rounds change for its own pull request: one behavior each.
- ADR numbers moved by one, because `main` took 0071 meanwhile.
- The owner's local edits on the macOS host overlapped two contracts and the loop guard. They were merged by hand and stay local.

## Validation Evidence
- Reviews: two rounds per slice. Spec by a fresh Claude `reviewer`, Logic and Threat by `zai/glm-5.4`, adversary by `gpt-6.2-sol`. After round 2, each blocking finding was reproduced by a failing test, or by two lines that contradict each other, then fixed.
- `tests/run-reviewer.test.mjs`: 31 pass on Linux and macOS; 112 mutations of the script are all caught; live runs with the three harnesses.
- `tests/read-only-bash.test.mjs`: 41 pass; 290 mutations, two of them equivalent; 53,586 recorded commands replayed, none lost.
- `tests/deploy-hosts-smoke.sh`: ok on Linux and macOS; 11 mutations caught.
- The two-round rule was read by three models of three families, nine cases each with a known answer: 27 of 27 right, and none asked for a third round.
- Live, after the deployment: a `scout` run read with a loop, a pipe, `rg` and `xargs`, and was refused a redirect, `sed -i` and `git push`. The runner answered on three hosts.
- `scripts/verify-agentic-infra full` on the last head: 41 of 44. `pi-tests`, `claude-agents-smoke` and `claude-skills-smoke` fail on that host on `main` too; the last two pass on a second host, and CI is green.
- Deployment: the four hosts that were on run the last `main`, `--apply` and `--check` clean. The macOS host kept its six local edits and its untracked files, bytes compared.

## Historical Replay

One valid run per case through `scripts/run-reviewer` with `zai/glm-5.4`, no tuning.

| Case | Result |
| --- | --- |
| A | miss |
| B | miss |
| C | miss |
| D (control) | clean |

## Follow-up State
- Listed, not fixed: file names that git quotes in `deploy-hosts`; a personal link that reaches a removed skill through another link; `--runner toString` gives a JavaScript error in place of the usage line.
- `scripts/run-reviewer`: a second Codex account needs `CODEX_HOME`, and `SIGKILL` on the runner leaves the reviewer running.
- Review dates: 2027-02-24 for ADR-0074 and ADR-0075.
- One Linux host of five was powered off on the day of the rollout, so the deployment criterion is met on four. `scripts/deploy-hosts <host>` brings it up to date.
- The scaffold copies of ten repositories on the macOS host, and of one idle clone on a Linux host, are out of the checkouts, in a dated archive with a manifest. Copies that a project tracks stay where they are.
- `git` cleanup: ten worktrees and every merged or superseded branch are gone. Two bundles on the owner's machine hold them all.
