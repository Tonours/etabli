---
status: accepted
date: 2026-12-16
tags: [review, skills, claude, pi, simplification]
affected_components: [skills/shared/pr-council-review/, claude/scopes/work/scripts/pr-autoreview/, skills/shared/plan-implement/SKILL.md, workflow/runtime/skill-surface.tsv, workflow/runtime/agentic-infra-checks.tsv, tests/pr-council-review.test.mjs]
---

# Replace the PR council engine with the built-in code review

`pr-council-review` keeps its name, so existing callers still work, but runs Claude Code's built-in `/code-review` on the PR instead of two readers, a verifier and reuse records. Opus 5.5 at medium effort is the default because it found more real bugs than Sonnet 5.5 on our own PRs. The runner ships beside `SKILL.md` in `skills/shared`, so Claude and Pi get it in every scope; it needs a logged-in `claude` CLI. A dry run is the default, `--post` adds one COMMENT review, and nothing approves a PR.

## Observed evidence

- The council lost its final trial against a single simple reader, after many tuned variants.
- On 9 PRs with 15 known defects, both on Sonnet 5.5 at medium effort, `/code-review` found 11 with 8 wrong findings out of 51, for $0.42 and 77 s per PR. The strongest third-party skill tried found 12 with 130 findings, for $1.21 and 173 s.
- On the same PRs, `/code-review` on Opus 5.5 found the same 11 defects. Two blind judges, Opus and Sonnet, both counted more other real bugs (35 against 26 to 28) and one fewer wrong finding (8 against 9, or 7 against 8). It cost $0.84 per PR against $0.42, in similar time. One run per PR, one repository.
- Every setup missed at least the same three defects. A clean result is therefore not an approval.

## Considered options

- Keep tuning the council: rejected, it cost more and found less.
- Add an adversary pass that challenges each finding: rejected for the automatic path. It can only remove the few wrong findings and cannot recover a missed defect. The `adversary` skill stays available on request.
- Keep Sonnet 5.5 as the default: rejected, half the price but about one real bug fewer per PR. `--model claude-sonnet-5-5` selects it.
- Call `/code-review` without a runner: rejected, because the caller needs an isolated checkout of the PR, a pinned head, a machine-readable verdict and a review that cannot approve.

## Consequences

Review reuse and `GO` disappear: a review never gates delivery. The result is text from a tool we do not control, so any format the runner cannot read ends `INCOMPLETE`, never clean.

`/code-review` obeys the rules files it reads: in a trial, a line added to `CLAUDE.md` by the PR changed its answer. The runner therefore reads those files at their base version. Text elsewhere in the diff can still try to influence the review, which can only comment.

## 2026-12-21 follow-up: Opus 5.6 is the default

The default model moves from Opus 5.5 to Opus 5.6, still at medium effort. Same 9 PRs and 15 known defects, both arms run fresh on Claude Code 2.1.354, one run per PR and arm, rule frozen before the runs. The same two judges, Opus 5.5 and Opus 5.6, graded both arms without seeing which was which.

| | Opus 5.5 | Opus 5.6 |
| --- | --- | --- |
| Known defects found | 8 | 10 |
| Other real bugs, per judge | 14, 13 | 42, 41 |
| Wrong findings, per judge | 8, 10 | 3, 5 |
| Mean cost per PR | $0.74 | $1.25 |
| Mean elapsed time per PR | 177 s | 128 s |

Limits: one repository, and both judges are Claude models. These times are means of elapsed time, not comparable with the medians above. Each model misses defects the other finds: 5.6 missed one that 5.5 found. `--model claude-opus-5-5` selects the previous default. A host needs Claude Code 2.1.354 or newer for 5.6.

## 2026-12-22 follow-up: work repositories get automatic verdicts

In a work repository the configured plugin runs unattended and only comments. The runner then posts the one verdict on the exact head: changes requested while a blocking finding is open on the PR, whoever posted it, or feedback kept on a ticket is, else approved. The plugin's own exports say what blocks. A run that proves neither ends `INCOMPLETE`: no verdict is confirmed. The owner wants a requested review to end reviewed with changes or approved, with nobody to finish it by hand.

The verdict moved out of the plugin because the plugin counts only what its own run posted. Guards around its approvals were tried first: each one left another way to approve over an older finding, another session's or another reviewer's. One decision on every open finding replaces them. The runner forces the plugin's verdict mode off with `--settings`, since the machine's own settings win over the environment.

A review counts as finished only when it posted something under its own run on this head. A verification counts as finished only with the end marker it files for this account, PR and head. Without it nothing is concluded, whatever else is open, unless it reopened a finding: that ruling is its own and requests changes. A regression it counted requests changes even when GitHub refused the comment. Preferences neither select a verification nor hold a verdict.

The runner never refuses a requested review because the head was reviewed or findings are open. It passes `--force` in the first case; the price is a full re-read of a head nobody changed.

Accepted risks:

- An approval can rest on a review with gaps: correctness read inline, a missing, ambiguous or unreachable ticket, a narrowed or absent lens. The approval names them. Correctness not read at all, a lens still running and an unsettled security finding still withhold it.
- Another reviewer's blocking finding holds the approval, even when the author fixed it: this account cannot verify it unattended. Someone else than the PR author has to rule it closed, or its reviewer or this account resolves the thread. The PR author closing or resolving it settles nothing, except on what they found reviewing their own PR, and a thread reopened since holds again. This account's own finding, closed by the PR author, is settled by the next review that passes: the plugin raises a closed defect again when it is still there. It has to be closed before that review starts. GitHub does not date a resolution, so a finding of this account that anyone reopened stays open until a verification closes it, even with its thread resolved. Once the PR author closes it, the next passing review settles it. The runner never resolves nor reopens a thread: it cannot tell one its verification failed to resolve from one a person reopened meanwhile. Left open, it holds the next request until someone resolves it. The same goes for a bot's High or Critical comment.

**Review date: 2027-02-16.** Delete the skill if it sees less than weekly use, or the runner if `/code-review` then covers pinning, isolation and comment-only posting itself.
