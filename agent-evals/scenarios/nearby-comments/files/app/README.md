# snapshots

Keeps the useful snapshots and deletes the others. A snapshot is a folder named by its UTC date, `2026-12-24T03:00:00Z`.

- `bin/prune.sh <folder>` applies the retention rule.
- `tools/report.py <folder>` prints the disk usage.
