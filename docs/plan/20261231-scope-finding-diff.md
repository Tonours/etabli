# Implemented: reviewers prove a scope finding with the base to head diff

## Metadata
- Archived: 2026-12-31
- Source plan: `PLAN.md`
- Source plan SHA-256: `7b137d6def5c9f0781bd250a8aa7b53985888a6c620ce6f8500bdc92c8b46e3a`
- Status: IMPLEMENTED
- Tier: high-risk; review: full
- Commit: 20fc4504
- Workflow initiative: none

## Outcome
- The Spec and Logic briefs define the change as the diff between base and head. A scope finding names a path and hunk of it, an empty diff for the path means it is not raised, and an earlier objection stands only while the diff still holds the change.
- `scripts/run-reviewer --diff-base` pins the diff from the merge base and names the command in the patch. `report.base` keeps the caller's commit.
- The parent runs the diff before it dismisses or resolves a scope objection. The auto-review prompt drops a delta finding that the full pull request diff does not hold.

## Decisions
- Three-dot diff: a base tip not merged yet would show its commits as reverted by the branch.
- Reviewers without a shell search the pinned patch. A shell would widen their permissions.
- A failed command or a path left out of the patch is not an empty diff.
- Only the diff settles an objection, whatever a commit message or an answer says. The first wording let a reviewer resolve a real edit from a commit message.
- The fixtures stay throwaway. The tracked checks are the contract smoke and the runner tests.

## Validation Evidence
- `bash tests/workflow-contract-coverage-smoke.sh`: pass.
- `node --test tests/run-reviewer.test.mjs`, in 33 groups: pass. The range test fails on the old runner.
- Fixtures, glm-5.4 with the final briefs: base-only change resolved with the empty result cited, edits in the merge commit raised as high and blocking on Logic. The old Logic brief let 3 of 5 real edits through. The false objection did not reproduce with the old briefs.
- `scripts/verify-agentic-infra shell-docs`: 38/44 on the first run. Three checks lacked the `yaml` package, three exceeded a time limit under load. Rerun alone, all six pass, but only the failed test was rerun in `routine-run-smoke` and `routine-adopt-smoke`. The full group was not rerun.
- Reviews, two rounds: Logic GO, Spec 1 low (test added), adversary GO WITH NOTES (3 low fixed).
- Escaped-defect replay: case A missed, control clean, both complete.

## Follow-up State
- Remaining risks: mutation probe unavailable (no reliable write sandbox on this host); the replay still misses case A.
