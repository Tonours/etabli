---
name: hybrid
description: Runs Frontier Plan + Cross-Family Adversary, delegates /implement to free local Qwen4, then runs a Frontier Visual Gate and Cross-Family Review without manual model switching.
argument-hint: [task description or --from-plan]
allowed-tools: [Read, Write, Edit, Glob, Grep, Bash, AskUserQuestion, Agent, Skill]
---

# Hybrid Plan & Implement

Follow `workflow/skills/hybrid-loop.md` (resolve in active harness home `~/.claude/`, `~/.pi/agent/`, or `~/.codex/`).

1. If no covering READY `PLAN.md` exists, write `PLAN.md` (`Status: DRAFT`) in the current frontier session following all of `workflow/skills/plan-loop.md`, its conditional sections included, with slices per § Slice design, then dispatch a cross-family Plan Adversary to harden it to `Status: READY`.
2. Run `run-hybrid --from-plan` (or `~/.pi/scripts/run-hybrid --from-plan`) — zero manual model switching: it runs local Qwen4 `/implement` (`$0`), automatically runs the Frontier Visual Verification Gate (`run-reviewer --axis visual`) on generated screenshots with a Qwen4 fix pass on `BLOCK`, runs cross-family `logic` (+ `threat`) code review, and outputs `summary.json` with exact token & cost savings.
3. Verify the final diff, archive `PLAN.md`, and report verdicts + cost savings.
