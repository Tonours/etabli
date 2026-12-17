---
status: accepted
date: 2026-12-16
tags: [review, skills, claude, pi, simplification]
affected_components: [skills/shared/pr-council-review/, claude/scopes/work/scripts/pr-autoreview/, skills/shared/plan-implement/SKILL.md, workflow/runtime/skill-surface.tsv, workflow/runtime/agentic-infra-checks.tsv, tests/pr-council-review.test.mjs]
---

# Replace the PR council engine with the built-in code review

`pr-council-review` keeps its name, so existing callers still work, but runs Claude Code's built-in `/code-review` on the PR instead of two readers, a verifier and reuse records. Sonnet 5.5 at medium effort is the default because that is the setting we measured. The runner ships beside `SKILL.md` in `skills/shared`, so Claude and Pi get it in every scope; it needs a logged-in `claude` CLI. A dry run is the default, `--post` adds one COMMENT review, and nothing approves a PR.

## Observed evidence

- The council lost its final trial against a single simple reader, after many tuned variants.
- On 9 PRs with 15 known defects, at the same model and effort, `/code-review` found 11 with 8 wrong findings out of 51, for $0.42 and 77 s per PR. The strongest third-party skill tried found 12 with 130 findings, for $1.21 and 173 s.
- Both missed the same three defects. A clean result is therefore not an approval.

## Considered options

- Keep tuning the council: rejected, it cost more and found less.
- Add an adversary pass that challenges each finding: rejected for the automatic path. It can only remove findings, eight here, and cannot recover a missed defect. The `adversary` skill stays available on request.
- Call `/code-review` without a runner: rejected, because the caller needs an isolated checkout of the PR, a pinned head, a machine-readable verdict and a review that cannot approve.

## Consequences

Review reuse and `GO` disappear: a review never gates delivery. The result is text from a tool we do not control, so any format the runner cannot read ends `INCOMPLETE`, never clean.

`/code-review` obeys the rules files it reads: in a trial, a line added to `CLAUDE.md` by the PR changed its answer. The runner therefore reads those files at their base version. Text elsewhere in the diff can still try to influence the review, which can only comment.

**Review date: 2027-02-16.** Delete the skill if it sees less than weekly use, or the runner if `/code-review` then covers pinning, isolation and comment-only posting itself.
