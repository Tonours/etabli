---
name: implement
description: Builds a covering READY plan. Use for implementation, not planning or unplanned fixes.
allowed-tools: [Read, Write, Edit, Glob, Grep, Bash, AskUserQuestion, Agent]
---

# Implement

Follow the shared contract in `workflow/skills/implementation-loop.md`. The
routing map `workflow/spec.md` wins on conflict; open it only when the route or
a gate is in doubt.

Resolve the same path in the workspace, then the active harness home (Codex: `~/.codex/`), then remaining `~/.pi/agent/` and `~/.claude/` copies. If absent, stop with `SHARED_CONTRACT_MISSING`.

Rules:
- Do not rerun full planning.
- Do not create `REVIEW.md`.
- The READY plan must cover the requested task; if the request names another
  task, run plan-loop first (implementation-loop.md steps 1–2).
- In `Execution: hybrid`, run bounded `qwen4-local` slices in Pi (standalone or foreground T3 `delegate_task`) and escalate objective triggers to read-only SOTA advisory per `workflow/skills/orchestration.md`. Before following the resolved contracts, run its launch preflight (`local-candidate-check preflight` on the resolved `orchestration.md`, `review.md` and `review-spec-hunter.md`); a `stale` file means refresh it or set `Owner: sota`.
