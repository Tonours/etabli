# Implemented: the council validator starts with phase A

## Metadata
- Archived: 2026-12-03
- Source plan: `PLAN.md` — council phase B starts with phase A
- Source plan SHA-256: `649f27c912ee124e3bdf94d65fdd78ae54053ee7ddd55123d5982d92b12bd8c6`
- Status: IMPLEMENTED
- Commit / branch: `57cf21f5` (feat/council-overlap), pushed to `main`
- Tier: standard; review: single

## Outcome
- On the full path the validator session starts right after the validator checkout, while phase A runs.
- At step 6 the validator runs `phase-a-wait.sh <phase-a-status.md> <slice>`, pre-allowed with `--allowedTools`; the status file is written only after every phase A gate passed.
- A phase A veto or double failure kills the validator group and posts nothing, exit codes unchanged (3, 1).
- The phase-A-only path keeps its sequential order.
- The validator timeout adds the longer phase A pass cap so the overlap does not eat its budget.

## Validation Evidence
- `bash tests/pr-review-flow-smoke.sh`: rc=0, 391 ok.
- `bash tests/pr-review-gates-smoke.sh`: rc=0.

## Review
- Logic reviewer GO WITH NOTES; timeout finding fixed, two risk notes accepted.

## Follow-up State
- Check on the next real council: validator start precedes phase A end, `timing codex` under 250 s.
