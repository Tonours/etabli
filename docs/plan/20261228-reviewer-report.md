# Implemented: a review leaves a report a program can check

## Metadata
- Archived: 2026-12-28
- Source plan: `PLAN.md` — write a review as a JSON report a program can check
- Source plan SHA-256: `0a2fdc89d44eac9b04dc85337cbd378f5c924b776ca18c0a5f3bba497d120dad`
- Status: IMPLEMENTED
- Tier: standard; review: single
- Commit / branch: feat/reviewer-report
- Workflow initiative: none

## Outcome
- `scripts/run-reviewer --report-out FILE` writes who reviewed, for which author family, which commits, the verdict and each finding.
- Anything but a finished, readable review is `status: incomplete` with its reason.

## Decisions
### An unread finding makes the report incomplete
- Context: reviewers write a finding in several forms (`severity: high`, `severity / high`, `high / file / line`).
- Choice: a line that may start a finding in an unknown form stops the reading.
- Rejected options: counting what was read, which would hide a finding.
- Consequences: a new form needs one line in the parser and its test.

## Validation Evidence
- `node --test tests/run-reviewer.test.mjs`: 38 pass.
- 16 real reports of 2026-12-28 read as written, except one cut answer, reported incomplete.
- Escaped-defect replay: not applicable (prompts and arguments are unchanged).

## Follow-up State
- Remaining risks: open questions are reported with a severity and left to the reader of the file.
- Next links: Fleet reads this file for an order in its own PR.
