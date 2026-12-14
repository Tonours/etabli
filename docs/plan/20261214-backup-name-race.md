# Implemented: Keep both backups when two deploys run in the same second

## Metadata
- Archived: 2026-12-14
- Source plan: `PLAN.md` — Keep both backups when two deploys run in the same second
- Source plan SHA-256: `2717e4c9b39c14933e1fbca3d8e511b27a05adbb8703e13776208845af191560`
- Status: IMPLEMENTED
- Tier: standard; review: single
- Commit / branch: `fix/backup-name-race`
- Workflow initiative: none

## Outcome
- `moveAside` in `scripts/lib/surfaces.mjs` names a backup `<name>.bak.<stamp>.<pid>`, so two live deploys never pick the same name.

## Context
- The stamp has a one-second resolution. Between the name choice and the rename, another deploy could use the same name, and the second rename overwrote the only copy of the user's file.

## Decisions
### Process id in the name
- Context: a first version reserved the name with an exclusive create.
- Choice: add the process id.
- Rejected options: the reservation. It failed when the entry changed type before the move, and an interrupted run left an empty backup.

## Accepted Drift
- Original plan/spec: a passing review before the PR.
- Implemented reality: the last review returned BLOCK on names above about 225 bytes.
- Why accepted: the longest deployed name is 39 bytes, the failure loses nothing, and the owner chose to open the PR.

## Validation Evidence
- `node --test tests/surfaces.test.mjs`: 106 pass, 0 fail; 6 fail without the process id.
- `scripts/verify-agentic-infra core`: 17/17.
- mutation probe: unavailable (needs the macOS sandbox).

## Follow-up State
- Remaining risks: the final rename in `ensureLink` can still replace a file created after its state check. It predates this change.
