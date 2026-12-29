# Implemented: ask for the commit ID alone in plan archives

## Metadata
- Archived: 2026-12-29
- Source plan: `PLAN.md` — ask for the commit ID alone in plan archives
- Source plan SHA-256: `95367f2dcd85bb2f1f0ec17723637e2889b7830d4ab04fbb4f5d6d6a842f05b8`
- Status: IMPLEMENTED
- Tier: standard; review: single
- Commit: `bed3c4f909616090fbb1664f32a72f00085e49c4`
- Workflow initiative: none

## Outcome
- The archive template has a `Commit` field for the commit ID alone, in place of `Commit / branch`.
- The template and `workflow/plan-archive.md` keep runtime branch names and full pull request URLs out of public archive metadata, also when an older archive is the starting point.

## Context
- A public repository can scan its files for private patterns kept outside the repository. Without them the scan still reports success, so the author sees the failure only in CI.

## Decisions
### Keep the leak scan as the gate
- Choice: `scripts/plan-cleanup` does not check the field.
- Rejected options: a refusal in the validator, which would also hit private repositories and archives being adapted.
- Consequences: an author who ignores the template is still stopped by the configured scan.

## Accepted Drift
- None.

## Validation Evidence
- Archive preparation replayed with a synthetic branch and pull request URL, through a sibling repository's leak scan, then `scripts/plan-cleanup --archive`:
  - old field: scan ok with 0 private patterns, exit 1 with the 2 fixture patterns; validator accepts.
  - new field: scan ok with 0 and with 2 patterns; validator accepts.
- `bash tests/plan-cleanup-smoke.sh`:
  - exit 1 on the old template, ok on the new one; exit 1 when the field leaves the metadata section.
- Review: one cross-family Logic review, GO WITH NOTES, two low findings fixed; spec: parent.

## Follow-up State
- Remaining risks: the wording guides authors, no check reads the field in a filled archive.
- Existing archives keep their recorded wording.
