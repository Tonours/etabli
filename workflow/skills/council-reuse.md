# Reuse council evidence

## Record before archive

Only an eligible clean final round can supply evidence. Require two fresh-context reviews plus a cross-family pass with effective-model provenance on the same acceptance criteria. The recorder packages bytes; the caller verifies those conditions. Commit the reviewed patch and fetch the base. Before the plan archive run one of:

```sh
~/.claude/scripts/pr-council-review/run.sh --record-review origin/<base> <complete-round-report> <reuse-file>
~/.claude/scripts/pr-council-review/run.sh --record-review origin/<base> <complete-round-report> --eligible-review
```

Use a private explicit destination outside the checkout or ignored. Check the exit status; a failed write preserves the old file. Only `--eligible-review` attests eligibility for automatic discovery. The recorder uses an atomic private file and the committed patch fingerprint. Keep private paths out of PRs.

## Consume

Both readers always run. The intent reader receives `--reuse-review <file>` as advisory evidence only on a matching fingerprint. Print it with `run.sh --reuse-sha origin/<base>`. It excludes additions of regular 100644 archives under `docs/plan/`. Recording refuses dirty or masked files and unsafe Git overrides. On `--post` without an explicit file the runner also looks for an eligible receipt in `~/.pr-council-reuse/` matching the checkout, base and patch, at most an hour old. Missing, mismatched and oversized reports (over 16,000 bytes) add no evidence.

For a small documentation follow-up, pass `--since <private-report.json>` from a trusted local full GO run. The runner requires an owner-only v2 file, the same PR, merge base, base tip, engine, intent, links, prior evidence and path set, and an ancestor head. Only a modification of one regular Markdown file under `docs/` with at most 40 added and removed lines combined qualifies. A delta never seeds another delta. Other cases get a full review. Use `--no-reuse` to disable both forms of reuse.
