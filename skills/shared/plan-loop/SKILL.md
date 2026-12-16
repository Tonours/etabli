---
name: plan-loop
description: Drafts or challenges PLAN.md. Use for planning to READY or CHALLENGED, not implementation.
argument-hint: <task description>
allowed-tools: [Read, Write, Edit, Glob, Grep, Bash, AskUserQuestion, Skill]
---

# Plan Loop

Read and follow the shared contract in `workflow/skills/plan-loop.md`.

Resolve the same path in the workspace, then the active harness home (Codex: `~/.codex/`), then remaining `~/.pi/agent/` and `~/.claude/` copies. If absent, stop with `SHARED_CONTRACT_MISSING`.

When `Execution: hybrid` targets `qwen4-local`, READY requires every local slice to be atomic with exact `Files / symbols` (at most 3 files with `file:line`), `Contract / invariants`, an explicit `Owner`, deterministic reproduction and one exact `Verify:` command. The SOTA parent owns open investigation, complex Git stacks, mutation and review.
