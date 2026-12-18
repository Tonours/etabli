---
name: pr-council-review
description: Reviews a GitHub PR with Claude Code's built-in review. Use on request, posts unless --dry-run.
argument-hint: "<PR number or URL> [owner/repo] [--dry-run] [--model NAME] [--effort LEVEL]"
allowed-tools: [Bash, Read, Glob, Grep]
---

# Review a PR

From a clone whose origin holds the PR, run `run.mjs <PR> [owner/repo] [flags]` from this skill's directory once and wait for it (20 minutes at most). It runs Claude Code's `/code-review` on the PR in a temporary worktree. Any harness can run it through its shell, as long as the `claude` CLI is installed and logged in.

By default it publishes: findings become one COMMENT review pinned to the reviewed head, with findings outside the diff in its body, and a clean review approves that head, except on the reviewer's own PR, where it posts nothing. An approval reads `Approved after review of <sha>: no finding posted.`; a finding opens with `**Must fix**`, `**Preferential**` or `**Pre-existing**`, its failure scenario folded below. Posted text never names the model or the tooling. Use `--dry-run` only when asked not to publish: it prints the findings and writes nothing. Never approve outside a clean run and never request changes. Keep the default model and effort (Opus 5.5, medium) unless asked: they are the measured setting. `--model claude-sonnet-5-5` halves the cost and finds fewer bugs.

## Read the result

The last stdout line is JSON. Read it together with the exit status and report the PR, head, findings, denied calls and review link.

- `CLEAN` (0): no finding. When posted, the approval rests on this review alone, which misses real defects.
- `FINDINGS` (1): about one finding in seven is wrong. Check each against the code before changing anything.
- `INCOMPLETE` (4): no verdict, with the cause in `error`. When `review_url` starts with `unknown`, the write may have succeeded: check the PR and never repeat it automatically.

Bad arguments exit 2. Treat missing JSON as incomplete.
