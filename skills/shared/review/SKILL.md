---
name: review
description: Reviews a local diff for regressions and plan drift. Use for findings, not PR threads or fixes.
argument-hint: [uncommitted | branch <base> | commit <sha>]
allowed-tools: [Read, Glob, Grep, AskUserQuestion, Agent]
---

# Review

Read and follow the shared contract in `workflow/skills/review.md` and the
rubric in `workflow/review-rubric.md`. The contract's hunt-and-filter section
names the hunter runner for each runtime.

Resolve the same path in the workspace, then the active harness home (Codex: `~/.codex/`), then remaining `~/.pi/agent/` and `~/.claude/` copies. If absent, stop with `SHARED_CONTRACT_MISSING`.

Rules:
- Stay read-only unless the user explicitly asks for validation beyond review.
- Do not hunt Logic in the parent.
- End with `Verdict: GO`, `Verdict: GO WITH NOTES`, or `Verdict: BLOCK`.
