# Implemented: Replace the PR council engine with the built-in code review

## Metadata
- Archived: 2026-12-17
- Source plan: `PLAN.md` — Replace the PR council engine with the built-in code review
- Source plan SHA-256: `ab5b99859285cb12e66db658153d705c5c1db7dd50f1056e6c2cd9ba5bda2ebc`
- Status: IMPLEMENTED
- Tier: standard; review: single
- Commit / branch: `feat/pr-council-code-review`; satellite `Tonours/fleet` on `feat/slack-review-comment-only`
- Workflow initiative: none

## Outcome
- `pr-council-review` runs Claude Code's `/code-review` (Opus 5.5, medium, see ADR-0064), dry run by default, one COMMENT review with `--post`, never an approval.
- The skill and its runner live in `skills/shared`, so Claude and Pi get them in every scope.
- The two-reader engine, its reuse records and their tests are deleted.
- Fleet's Slack review only comments. A `clean` verdict ends the follow-up without an approval.

## Context
- Head-to-head on 9 PRs and 15 labels: 11 labels found, 8 wrong findings of 51, $0.42 and 77 s per PR.
- `claude/scopes/work/scripts/pr-autoreview/run.sh` sourced the council's `lib.sh`; it now has its own trimmed copy.

## Decisions
### The runner posts, not `/code-review --comment`
- Choice: one `gh api` review pinned to the reviewed head.
- Rationale: the event is fixed to COMMENT and a moved head posts nothing.
### No adversary pass
- Choice: keep the `adversary` skill on request only.
- Rationale: it can only remove findings, eight here, and cannot recover a missed defect.

## Accepted Drift
- Original plan/spec: ignore project settings, hooks and MCP.
- Implemented reality: the runner also restores `CLAUDE.md`, `AGENTS.md` and `.claude/` to their base version.
- Why accepted: in a trial, a line the PR added to `CLAUDE.md` changed the review's answer. After the fix it did not.

## Validation Evidence
- `node --test tests/pr-council-review.test.mjs`:
  - result: 18 pass.
- `scripts/verify-agentic-infra full`:
  - result: 50/50.
- Three real dry runs on public Fleet PRs:
  - result: findings read, nothing posted.
- Cross-family Logic review of both diffs:
  - result: no finding. It ran before the rules-file fix and a Fleet test update.
- Fleet on Linux, branch against base:
  - result: no failure left that the base does not have, apart from three flaky tests that pass alone.

## Follow-up State
- Remaining risks:
  - Text elsewhere in the diff can still try to influence the review, which can only comment.
  - `/code-review` output is text we do not control; an unreadable format ends INCOMPLETE.
- Next links: ADR-0064, reviewed on 2027-02-16; Fleet ADR-0048.
