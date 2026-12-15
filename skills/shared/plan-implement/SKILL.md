---
name: plan-implement
description: Plans and builds end to end. Use for planned delivery, not planning alone or plan-free fixes.
argument-hint: [task description]
allowed-tools: [Read, Write, Edit, Glob, Grep, Bash, AskUserQuestion, Agent, Skill]
---

# Plan and implement

Plan with `workflow/skills/plan-loop.md` when the task lacks a covering READY plan. Then follow `workflow/skills/implementation-loop.md` for its tier, checks, review and archive. Resolve missing contracts in the active harness home (Codex: `~/.codex/`), then remaining `~/.pi/agent/` and `~/.claude/` copies. If absent, stop with `SHARED_CONTRACT_MISSING`. An explicit `/plan-implement` invocation keeps the plan gate. Continue from READY without confirmation.

In `Execution: hybrid`, execute local slices via a single foreground T3 `delegate_task` on `qwen4-local` (SOTA parent owns `PLAN.md` and advisory) or via `PLAN.md` handoff to a standalone Pi parent session (using `sota-advise` for read-only SOTA advisory on escalation).

Before archiving a clean final round that meets council evidence requirements (same criteria, two fresh-context reviews plus a cross-family pass with effective-model provenance), record it per `workflow/skills/council-reuse.md`.

## Delivery

After validation, archive and push:

- Direct commit on the default branch: report the pushed SHAs.
- No Linear ticket: open the PR with `pr` and return its link.
- Linked Linear ticket (branch or brief): open the PR with `pr`. Run the council via `~/.claude/scripts/pr-council-review/run.sh <N> --post`, adding `--reuse-review <file>` for an explicit eligible record. Require a terminal JSON verdict of `GO` with exit 0. `FINDINGS`, `UNCERTAIN` and `INCOMPLETE` block delivery. After an ambiguous write check the remote before any new run. Missing runner, failure or timeout without a verdict: report `council: unavailable` and stop blocked. Fix blockers, push and rerun, at most three rounds. Still blocking: report findings and leave the ticket untouched. Only after GO move the ticket to In Review and return the PR link. Under Fleet request that status change via `fleet question`.
