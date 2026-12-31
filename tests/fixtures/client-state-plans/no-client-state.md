# Sort the export by creation date
- Status: READY
- Branch: fix/export-order
- Last revised: 2026-12-31

## Goal and scope
The nightly CSV export lists the oldest record first. Out: the columns. Route plan-implement, role parent, stop at the open PR.

## Steps
1. `src/export.js`: order the query by `created_at`, then `id`. Check: `node --test test/export.test.js`. Status: pending.

## Checks
- Run the export on three records created out of order: the rows come out oldest first. Must catch the insertion order, and two records with the same date.

## Risks and decisions
None.
