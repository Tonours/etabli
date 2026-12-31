# Implemented: the pr skill attaches captures to PRs

## Metadata
- Archived: 2026-12-30
- Source plan: `PLAN.md` — attach screenshots and videos to PRs from the pr skill
- Source plan SHA-256: unavailable, `scripts/run-hybrid` removed the root plan before this record was written
- Status: IMPLEMENTED
- Tier: standard; review: full
- Commit: none
- Workflow initiative: none

## Outcome
- `skills/shared/pr/SKILL.md` attaches captures with the native `gh pr create|edit|comment --attach`, and rewrites a published PR from its published body.
- `skills/shared/pr/attach-url.mjs <file> <owner/repo>` uploads one capture and prints its URL, for `gh pr review`, which has no `--attach`.

## Context
- cli/cli v2.101.0 `internal/attachments/client.go`: the endpoint, its query and its `{"url"}` answer. GitHub does not document it; `gh --attach` uses it.
- `gh api --input` sends the bytes and the token, so the script never reads a token.

## Decisions
### The repository is a required argument
- Choice: no default from the current directory.
- Rationale: a capture meant for a private PR could be uploaded against the public repository of the checkout.

### The type comes from the extension
- Choice: refuse symlinks, do not read the content.
- Rejected options: signature checks, written during the review fixes, then removed. They refused valid SVG and QuickTime files, and `gh --attach` checks the extension only.

## Accepted Drift
- Original plan: optional repository. Implemented: required, after review.
- The local fix pass and its fallback both timed out. The parent session finished and simplified the script, its tests and the skill text after round 2, so no reviewer read the final wording.

## Validation Evidence
- `node --test tests/pr-attach-url.test.mjs`: 7 pass.
- Real endpoint: a one-pixel PNG uploaded against a public repository returned a `user-attachments/assets` URL, 404 for an anonymous reader. A repository without write access was refused before the upload.
- Round 1: logic BLOCK (a rewrite from the draft replaced uploaded URLs with local paths), threat GO WITH NOTES. Round 2: both GO WITH NOTES. Reviewer model: `claude-opus-5-6`.

## Follow-up State
- Remaining risks: a symlinked parent directory is followed; `gh --attach` itself has no symlink check here, only the instruction to attach captures made for the change.
