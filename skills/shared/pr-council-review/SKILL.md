---
name: pr-council-review
description: Reviews a GitHub PR with Claude Code's built-in review, or the employer's review plugin in work repositories. Use on request, posts unless --dry-run.
argument-hint: "<PR number or URL> [owner/repo] [--dry-run] [--model NAME] [--effort LEVEL]"
allowed-tools: [Bash, Read, Glob, Grep]
---

# Review a PR

From a clone whose origin holds the PR, run `run.mjs <PR> [owner/repo] [flags]` from this skill's directory once and wait for it (20 minutes at most). It runs Claude Code's `/code-review` on the PR in a temporary worktree. Any harness can run it through its shell, as long as the `claude` CLI is installed and logged in.

By default it publishes: findings become one COMMENT review pinned to the reviewed head, with findings outside the diff in its body, and a clean review approves that head, except on the reviewer's own PR, where it posts nothing. An approval reads `Approved after review of <sha>: no finding posted.`; a finding opens with `**Must fix**`, `**Preferential**` or `**Pre-existing**`, its failure scenario folded below. Posted text never names the model or the tooling. Use `--dry-run` only when asked not to publish: it prints the findings and writes nothing. Never approve outside a clean run and never request changes, except as a work repository's plugin decides below. Keep the default model and effort (Opus 5.6, medium) unless asked: they are the measured setting, and need Claude Code 2.1.354 or newer. `--model claude-opus-5-5` costs about 40% less and finds fewer bugs.

## Work repositories

When the PR's org is listed in `~/.config/etabli/work-orgs` and `~/.config/etabli/work-review.json` exists, the runner hands the PR to the employer's review plugin instead, unattended, from the current clone, and waits up to 60 minutes. The plugin's own rules decide what it posts, approval and change requests included. The file names the plugin and its two skills, plus the environment each run gets, a fork's PR taking `fork_env` and no permission bypass:

```json
{ "plugin": "<name>", "review": "<review skill>", "verify": "<fix verification skill>", "env": { "<VAR>": "1" }, "fork_env": { "<VAR>": "1" } }
```

An open finding of yours that the author answered runs `verify`; open findings nobody answered run nothing and end `INCOMPLETE`; anything else runs `review`, with `--dry-run` passed through. A dry run never verifies. `--model` does not apply. The JSON adds `skill` and `report`, the first line of the plugin's report, and `findings` stays null: read the report and the review link.

## Read the result

The last stdout line is JSON. Read it together with the exit status and report the PR, head, findings, denied calls and review link.

- `CLEAN` (0): no finding. When posted, the approval rests on this review alone, which misses real defects.
- `FINDINGS` (1): in the benchmark up to one finding in ten was wrong, and more on some PRs. Check each against the code before changing anything.
- `COMMENTED` (3): work repositories only, a comment review without a verdict, such as on your own PR. Read the report.
- `INCOMPLETE` (4): no verdict, with the cause in `error`. When `review_url` starts with `unknown`, the write may have succeeded: check the PR and never repeat it automatically.

Bad arguments exit 2. Treat missing JSON as incomplete.
