---
name: pr-council-review
description: Runs the cross-family council on a GitHub PR. Use on request, dry-run unless --post.
argument-hint: "<PR number or URL> [owner/repo] [--post] [--phase-a-model <alias>] [--no-codex] [--codex-model <model>] [--reuse-review <file>]"
allowed-tools: [Bash, Read, Glob, Grep]
---

# Run a PR council

From the PR repository run `~/.claude/scripts/pr-council-review/run.sh <PR> [owner/repo] [flags]` once with the requested flags. Default is a dry run. Use `--post` when asked to publish. The script owns the passes, linked-PR checks, GitHub writes and retryable failures. It requires an open PR and the deployed `thermo-nuclear-code-quality-review` skill.

## Read the result

Preserve stdout and stderr unchanged in a private run log and capture the council exit code. If the harness files Bash output, use its log. Extract phase B first:

```sh
bash -c '. ~/.claude/scripts/pr-council-review/lib.sh && phase_b_output "$1"' _ "<log-file>"
```

If output stays inline, read phase B in that stream. A nonzero exit or failed extraction means the run is incomplete. Report retained findings separately from confirmed posts. Process exit zero is not approval. Check the validator verdict, denials and run marker. Open phase A for disputed or missing evidence. Report the PR, findings per phase, surviving count, posting status and report paths.

## Branches

- Phase A runs parallel read-only code, maintainability and Codex reviews. Claim cross-family only when the Codex pass succeeded. Phase B investigates candidates, checks linked PR dependencies and owns the verdict. Posted comments by a viewer do not prove approval.
- With a completed validator review on this head the script runs phase A and verifies its findings. It can post a COMMENT and leaves approval to the validator. `--phase-a-only` needs a configured validator login; `--with-validator` forces phase B.
- To record or consume an eligible prior round, follow `workflow/skills/council-reuse.md` (workspace or harness home). For explicitly fresh phase A use `--no-reuse`.
- A permission denial vetoes the round (exit 3). Incomplete model session: exit 4. A stalled phase A pass leaves the gate to report the gap; a stalled validator exits 124. Inspect the last event/tool in the kept log. Rerun an interrupted round or changed head with the same script.
- Council effort defaults to high. `PR_COUNCIL_VALIDATOR_EFFORT=medium` opts in for phase B only; `--effort` takes precedence. Phase-A-only forces high. Use `run.sh --help` for supported overrides. Per-pass usage is logged in `~/.claude/logs/pr-review-usage.log`.
