# Reuse a completed council phase A

## Record before archive

Only an eligible clean final round can supply phase A: two fresh-context reviews plus a cross-family pass with effective-model provenance on the same acceptance criteria. The recorder packages bytes; the caller verifies those conditions. Commit the reviewed patch and fetch the base. Before the plan archive run one of:

```sh
~/.claude/scripts/pr-council-review/run.sh --record-review origin/<base> <complete-round-report> <reuse-file>
~/.claude/scripts/pr-council-review/run.sh --record-review origin/<base> <complete-round-report> --eligible-review
```

Use a private explicit destination outside the checkout or ignored. Check the exit status; a failed write preserves the old file. Only `--eligible-review` attests eligibility for automatic discovery. The recorder uses an atomic private file and the committed patch fingerprint. Keep private paths out of PRs.

## Consume

`--reuse-review <file>` (or `PR_COUNCIL_REUSE_REVIEW`) supplies the exact report when its fingerprint matches. `run.sh --reuse-sha origin/<base>` prints that fingerprint for a clean eligible checkout. Additions of regular 100644 archive files under `docs/plan/` are excluded. Dirty or untracked changes, masked index flags, unsafe Git overrides or a submodule checkout refuse recording. Fix the reported condition or run full phase A.

A posted round using the full validator, with reuse enabled and no explicit file, can discover an eligible record in `~/.pr-council-reuse/`. It must match the checkout, base and patch and be at most one hour old. Legacy explicit files stay manual. On missing, mismatched, unsafe or expired evidence, run full phase A. A previously reviewed head defaults to phase-A-only verification. `--with-validator` selects the full validator. Reuse never bypasses the validator gate. Use `--no-reuse` for fresh passes, including comparisons with different models or effort.
