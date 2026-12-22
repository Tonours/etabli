---
name: pr-council-review
description: Reviews a GitHub PR with Claude Code's built-in review, or the employer's review plugin in work repositories. Use on request, posts unless --dry-run.
argument-hint: "<PR number or URL> [owner/repo] [--dry-run] [--model NAME] [--effort LEVEL]"
allowed-tools: [Bash, Read, Glob, Grep, Skill]
---

# Review a PR

From a clone whose origin holds the PR, run `run.mjs <PR> [owner/repo] [flags]` from this skill's directory once and wait for it (20 minutes at most). It runs Claude Code's `/code-review` on the PR in a temporary worktree. Any harness can run it through its shell, as long as the `claude` CLI is installed and logged in.

By default it publishes: findings become one COMMENT review pinned to the reviewed head, with findings outside the diff in its body, and a clean review approves that head, except on the reviewer's own PR, where it posts nothing. An approval reads `Approved after review of <sha>: no finding posted.`; a finding opens with `**Must fix**`, `**Preferential**` or `**Pre-existing**`, its failure scenario folded below. Posted text never names the model or the tooling. Use `--dry-run` only when asked not to publish: it prints the findings and writes nothing. Never approve outside a clean run and never request changes, except as a work repository's plugin decides below. Keep the default model and effort (Opus 5.6, medium) unless asked: they are the measured setting, and need Claude Code 2.1.354 or newer. `--model claude-opus-5-5` costs about 40% less and finds fewer bugs.

## Work repositories

For orgs in `~/.config/etabli/work-orgs` with `~/.config/etabli/work-review.json`, run from the target clone. Only open PRs qualify. The runner never refuses a requested review because the head was reviewed or findings are open. The plugin still stops when its own CI review is running on the head, or when it cannot read its review record: say so. The configured review skill is the default, with `--force` when the plugin already reviewed that head. Open marked findings select verification instead once the author replied or changed the affected path. Dry runs never verify. A fresh plugin review takes the URL alone. The plugin reserves `--post` for replaying a saved dry run.

When the configuration’s `env` sets both `<PLUGIN>_UNATTENDED` and `<PLUGIN>_AUTO_VERDICT` to `"1"` (`<PLUGIN>` is the configured plugin name in upper case), allow up to 60 minutes. The runner starts the configured plugin once in a separate Claude process for eligible same-repository PRs. The plugin may approve, request changes or withhold a verdict. Read its report and the confirmed GitHub review. Never repeat the command or post a verdict yourself. A comment alone is not an approval, with one exception: when the run passed with nothing blocking and withheld its verdict only because a small tier read correctness inline or no ticket is linked, the runner approves the same head itself.

When a review runs past open findings, nobody approves: the plugin posts its comments without a verdict, and the runner reports `FINDINGS` or `WAITING`. The runner reads the open findings again right before the launch and once the run ends, so one posted meanwhile counts too. An unresolved thread counts when it opens with a blocking tag, such as `**Must fix**`, even written by hand or reopened after the plugin closed it. When two runs of this account end on the head together, the result is `INCOMPLETE`.

Dry runs, self reviews and CI stay outside automatic mode. A fork requires `<PLUGIN>_NO_EXEC=1` in the calling session. Unattended verification only covers this account’s findings. On `HANDOFF` only, invoke `command` once with the Skill tool in this conversation. If unavailable, report the command and stop. The plugin handles confirmation. When the JSON carries `findings`, that many earlier findings are still open and the plugin may not count them: refuse any approval it offers, and report the count. Without `findings`, run `run.mjs` again with `--dry-run` right before accepting an approval: in a work repository it only reads. Refuse the approval when that JSON carries `findings` or is not a `HANDOFF`. `--model` does not apply.

## Read the result

The last stdout line is JSON. Read it together with the exit status and report the PR, head, findings, denied calls and review link.

- `CLEAN` (0): the plugin run ended in a confirmed approval, or no built-in finding. When posted, the approval rests on this review alone, which misses real defects.
- `FINDINGS` (1): the plugin requested changes, or the built-in review found issues. In the benchmark up to one built-in finding in ten was wrong, and more on some PRs. Check each against the code before changing anything.
- `WAITING` (6): the review ran and found nothing new to block on, but `findings` earlier ones are still open. Keep the follow-up open. Fleet passes `--fleet-head <sha>` and owns the report. Never trigger a second verification.
- `HANDOFF` (5): work repositories only. Run `command` in this conversation as described above, then report its outcome.
- `INCOMPLETE` (4): no verdict, with the cause in `error`. When `review_url` starts with `unknown`, the write may have succeeded: check the PR and never repeat it automatically.

Bad arguments exit 2. Treat missing JSON as incomplete.
