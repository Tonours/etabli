---
name: plan-loop
description: Drafts or challenges PLAN.md. Use for planning to READY or CHALLENGED, not implementation.
argument-hint: <task description>
allowed-tools: [Read, Write, Edit, Glob, Grep, Bash, AskUserQuestion, Skill]
---

# Plan Loop

Read and follow the shared contract in `workflow/skills/plan-loop.md`.

Resolve the same path in the workspace, then the active harness home (Codex: `~/.codex/`), then remaining `~/.pi/agent/` and `~/.claude/` copies. If absent, stop with `SHARED_CONTRACT_MISSING`.

When `Execution: hybrid` targets `qwen4-local` (or is auto-selected on non-work-org repos when the user mentions `qwen`, `qwen4`, `hybrid`, or `hybride`), READY requires every local slice to be atomic with exact `Files / symbols` (at most 3 files with `file:line`), `Contract / invariants`, an explicit `Owner`, deterministic reproduction, one exact `Verify:` command, a slice id, `Inputs`, `Frozen`, `Forbidden`, `Stop if` and a parent-held `Holdout` (path + sha256) per `workflow/skills/plan-loop.md` step 4. The SOTA parent (Claude Opus 5.5 `high`, GPT-6.3 Astra `medium`, or Gemini Neon `high`) owns planning, open investigation, Holdouts, complex Git stacks, mutation and review; from a local Qwen Pi session, `pi/extensions/qwen4-hybrid-router.ts` routes to `scripts/hybrid-sota-dispatch`.
