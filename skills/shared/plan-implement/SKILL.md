---
name: plan-implement
description: Plans and builds end to end. Use for planned delivery, not planning alone or plan-free fixes.
argument-hint: [task description]
allowed-tools: [Read, Write, Edit, Glob, Grep, Bash, AskUserQuestion, Agent, Skill]
---

# Plan and implement

Plan with `workflow/skills/plan-loop.md` when the task lacks a covering READY plan. Then follow `workflow/skills/implementation-loop.md` for its tier, checks, review and archive. Resolve missing contracts in the active harness home (Codex: `~/.codex/`), then remaining `~/.pi/agent/` and `~/.claude/` copies. If absent, stop with `SHARED_CONTRACT_MISSING`. An explicit `/plan-implement` invocation keeps the plan gate. Continue from READY without confirmation.

In `Execution: hybrid`, execute local slices via a single foreground T3 `delegate_task` on `qwen4-local` (SOTA parent owns `PLAN.md` and advisory) or via `PLAN.md` handoff to a standalone Pi parent session (using `sota-advise` for read-only SOTA advisory on escalation). On non-work-org repositories, mentioning `qwen`, `qwen4`, `hybrid`, or `hybride` automatically selects `Execution: hybrid`: when already on a SOTA parent (Claude Opus 5.6 `high`, GPT-6.3 Astra `medium`, or Gemini Neon `high`), keep planning, plan adversary, Holdouts, cross-file integration, `local-candidate-check`, and review on SOTA while delegating read-only scouts and bounded 1–3 file leaf slices to `qwen4-local`; when invoked from a local Qwen Pi session, `pi/extensions/qwen4-hybrid-router.ts` intercepts and hands off to `scripts/hybrid-sota-dispatch`. Before following the resolved contracts, run the launch preflight (`local-candidate-check preflight` on the resolved `orchestration.md`, `review.md` and `review-spec-hunter.md`) per `workflow/skills/orchestration.md` § Hybrid; a `stale` file means refresh it or set `Owner: sota`.

## Delivery

After validation, archive and push:

- Direct commit on the default branch: report the pushed SHAs.
- No Linear ticket: open the PR with `pr` and return its link.
- Linked Linear ticket (branch or brief): open the PR with `pr`. Run `pr-council-review` on it once with `--post`. Its findings are advisory and never block delivery: check each against the code, fix the real ones, report the others and any `INCOMPLETE` or missing run. Then move the ticket to In Review and return the PR link. Under Fleet request that status change via `fleet question`.
