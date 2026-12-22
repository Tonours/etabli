---
name: pr-council-review
description: Reviews a GitHub PR with Claude Code's built-in review, or the employer's review plugin in work repositories. Use on request, posts unless --dry-run.
argument-hint: "<PR number or URL> [owner/repo] [--dry-run] [--model NAME] [--effort LEVEL]"
allowed-tools: [Bash, Read, Glob, Grep, Skill]
---

# Review a PR

From a clone whose origin holds the PR, run `run.mjs <PR> [owner/repo] [flags]` from this skill's directory once and wait for it (20 minutes at most). It runs Claude Code's `/code-review` on the PR in a temporary worktree. Any harness can run it through its shell, as long as the `claude` CLI is installed and logged in.

By default it publishes: findings become one COMMENT review pinned to the reviewed head, with findings outside the diff in its body, and a clean review approves that head, except on the reviewer's own PR, where it posts nothing. An approval reads `Approved after review of <sha>: no finding posted.`; a finding opens with `**Must fix**`, `**Preferential**` or `**Pre-existing**`, its failure scenario folded below. Posted text never names the model or the tooling. Use `--dry-run` only when asked not to publish: it prints the findings and writes nothing. Never approve or request changes yourself: only the runner does. Keep the default model and effort (Opus 5.6, medium) unless asked: they are the measured setting, and need Claude Code 2.1.354 or newer. `--model claude-opus-5-5` costs about 40% less and finds fewer bugs.

## Work repositories

For orgs in `~/.config/etabli/work-orgs` with `~/.config/etabli/work-review.json`, run from the target clone. Only open PRs qualify. The runner never refuses a requested review because the head was reviewed or findings are open. The configured review skill is the default, with `--force` when the plugin already reviewed that head. Open marked findings select verification instead once the author replied or changed the affected path. Dry runs never verify. A fresh plugin review takes the URL alone. The plugin reserves `--post` for replaying a saved dry run.

When the configuration’s `env` sets both `<PLUGIN>_UNATTENDED` and `<PLUGIN>_AUTO_VERDICT` to `"1"` (`<PLUGIN>` is the configured plugin name in upper case), allow up to 60 minutes. For eligible same-repository PRs the runner starts the plugin once in a separate Claude process, which only comments, then posts the one verdict itself on the reviewed head:

- a blocking finding is still open on the PR, whoever posted it, a bot's High or Critical included, feedback kept on a ticket is still open, or the verification found a regression: changes requested;
- none is, and the review passed or the verification left its end marker for this head: approved. After a review the body names the gaps the plugin reported, such as a missing ticket. A run without a correctness reading, with a lens still running or with an unsettled security finding is not a pass;
- otherwise `INCOMPLETE`: no verdict is confirmed. The run failed, the review posted nothing for this head, the verification stopped before its end marker and only findings it had yet to read block, the head moved, the plugin stopped because its own CI review is running or its record is unreadable, or a security finding is unsettled with no open ticket thread on the PR. The plugin's own comments may already be on the PR.

Never approve outside a clean run, repeat the command or post a verdict yourself. Verification only covers this account’s findings: another reviewer’s blocking finding holds the approval until that reviewer closes it or resolves its thread. This account resolving the thread settles it too, the PR author resolving it does not, a bot's thread included. A finding of this account the PR author closed waits for the next review that passes, which would raise it again if it were still there. One that anyone reopened stays open until a verification closes it, even with its thread resolved. The runner never resolves nor reopens a thread: one left open after its verdict holds the next request until someone resolves it.

Dry runs, self reviews and CI stay outside automatic mode. A fork requires `<PLUGIN>_NO_EXEC=1` in the calling session. On `HANDOFF` only, invoke `command` once with the Skill tool in this conversation. If unavailable, report the command and stop. The plugin handles confirmation. `--model` does not apply.

## Read the result

The last stdout line is JSON. Read it together with the exit status and report the PR, head, findings, denied calls and review link.

- `CLEAN` (0): the head was approved, or the built-in review has no finding. When posted, the approval rests on this review alone, which misses real defects.
- `FINDINGS` (1): the runner requested changes on a work PR, `findings` counting the blocking ones open, or else the regressions its verification found, or the built-in review found issues. In the benchmark up to one built-in finding in ten was wrong, and more on some PRs. Check each against the code before changing anything. Fleet passes `--fleet-head <sha>` and owns the report.
- `HANDOFF` (5): work repositories only. Run `command` in this conversation as described above, then report its outcome.
- `INCOMPLETE` (4): no verdict, with the cause in `error`. When `review_url` starts with `unknown`, the write may have succeeded: check the PR and never repeat it automatically.

Bad arguments exit 2. Treat missing JSON as incomplete.
