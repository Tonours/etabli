---
status: accepted
date: 2026-12-11
supersedes: [ADR-0055]
tags: [hooks, tokens, claude, simplification]
affected_components: [claude/hooks/batch-reads-nudge.mjs, workflow/runtime/batch-reads-nudge.mjs, claude/settings.workflow-hooks.json, scripts/lib/claude-hooks-fragment.mjs, workflow/runtime/agentic-infra-checks.tsv, claude/README.md]
---

# Retire the `batch-reads-nudge.mjs` Claude hook

Remove `claude/hooks/batch-reads-nudge.mjs`, `workflow/runtime/batch-reads-nudge.mjs`, and `tests/batch-reads-nudge.test.mjs`, remove the `*` `PreToolUse` hook group from `claude/settings.workflow-hooks.json`, add `batch-reads-nudge.mjs` to `RETIRED_HOOK_COMMANDS` in `scripts/lib/claude-hooks-fragment.mjs`, and remove `batch-reads-nudge-test` from `workflow/runtime/agentic-infra-checks.tsv`. Running `scripts/claude-hooks-merge` on each host strips the retired entry and its emptied `*` group from `~/.claude/settings.json`, while `scripts/deploy-agent-workflow --apply` prunes the stale hook symlink.

Context. ADR-0055 added a `PreToolUse` `*` hook spawning a `node` process on every Claude tool call to nudge batched reads, justified by a 2026-12-04 estimate of 40 % lone read-only calls on `macbook-work`. A 2026-12-11 descriptive transcript re-audit across two consecutive 7-day windows on `macbook-work` (27 November–4 December: 24 350 turns / 31 614 tool calls; 4–11 December: 22 398 turns / 29 148 tool calls) showed:

- Under the hook's exact `isLoneRead` predicate, strict lone-read turns are only `7.4 %` / `6.7 %` (`1 797` / `1 497` turns) and broad read-only turns (`Read`/`Grep`/`Glob`/`Bash`) are `27.0 %` / `27.6 %`, with only `362` / `223` runs of `>= 2` consecutive lone reads across the entire week.
- On `megamarchy` (the only host where the hook was actually wired in live `~/.claude/settings.json` prior to rollout), strict `isLoneRead` was `9.0 %` across all turns (`14.9 %` main thread). On `macbook-work`, the hook was not yet wired on either root (`~/.claude` or `~/.claude-perso`), making `29 148` calls/week the conditional `node` hook-spawn ceiling if wired.
- Spawning a `node` process on every single tool call (matcher `*`) for a narrow single-digit percentage of lone reads adds per-call latency, process overhead, and temp-log state for negligible gain. On 2026-12-11 the owner approved accelerating retirement ahead of the 2026-12-18 review date.

Rejected options. Waiting until 2026-12-18 after wiring the hook on `macbook-work` was rejected by the owner because the baseline strict `isLoneRead` rate is already single-digit (`6.7–7.4 %`) and does not justify a `*` per-tool-call `node` spawn. Narrowing the matcher to `Read|Grep|Glob|Bash` was rejected because the lone-read detector requires seeing non-read calls to reset runs.

## Consequences

- Claude returns strictly to write-guard hooks (`no-comments-guard.mjs`, `pr-body-guard.mjs`, and read-only subagent Bash guard) plus the owner-installed `rtk` hook (ADR-0049).
- `scripts/claude-hooks-merge` removes `batch-reads-nudge.mjs` and its emptied `*` group cleanly from existing hosts while preserving active guards and user hooks, and `scripts/claude-hooks-check` flags any host where it remains wired.
- ADR-0055 is superseded by this decision.
