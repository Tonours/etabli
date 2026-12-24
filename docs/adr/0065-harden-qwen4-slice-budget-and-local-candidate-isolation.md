---
status: superseded by ADR-0072
date: 2026-12-17
tags: [workflow, pi, local-models, guards, hybrid]
affected_components: [workflow/runtime/pr-body-guard.mjs, pi/extensions/qwen4-tool-loop-guard.ts, scripts/local-candidate-check, workflow/spec.md, workflow/skills/orchestration.md, workflow/skills/implementation-loop.md]
superseded_by: ADR-0072
---

# Harden Qwen4 slice budget and local candidate isolation

This amends ADR-0063 in two places and hardens the local hybrid guardrails introduced in PR #192:

1. **Plan-free `qwen4-local` scope**: plan-free execution on `qwen4-local` is restricted to `small` tasks and opt-in read-only scouting. A `bounded-fix` runs on SOTA, or uses a full hybrid plan with `local-candidate-check` when delegating to `qwen4-local`.
2. **Enforceable `SLICE_BUDGET`**: `SLICE_BUDGET` is enforced as a process-lifetime top-level turn cap (`PI_SLICE_ID`, `PI_SLICE_MAX_TURNS`, default `12`, `PI_SLICE_EXIT` in a dedicated `mktemp -d` directory outside any run or Holdout directory) plus an external wall-clock deadline (`timeout -s TERM -k 15` in standalone Pi, or `task_cancel` in T3). Because the guard reads no workspace files and does not inspect `Verify`, the parent always runs `local-candidate-check check` first after any terminal signal (including `SLICE_BUDGET`) and integrates if `check` returns `accept`.
3. **Isolated `--deps-dir` and checkout fencing**: `scripts/local-candidate-check check` refuses `--holdout`, `--contract`, and `--deps-dir` sources inside any checkout of the repository (and refuses any `--deps-dir` store containing a checkout, `--out`, or `TMPDIR`), and copies `--deps-dir` stores independently into `holdout-checkout` and `verify-checkout` after freezing the candidate tree under unchanged `local-candidate-check protocol: 1`.
4. **Work-org model guard**: `workflow/runtime/pr-body-guard.mjs` blocks versioned non-Claude model families (`gpt`, `glm`, `deepseek`, `mistral`, `gemini`, `grok`, `kimi`, `qwen4`, `qwen4-local`, `qwen3.6`, `llama3`, `gemma4`) and local stack providers (`basalt-local`, `clef-local`, `d1-2b`, `LiquidAI`, `Liquid AI`, `lfm3`, `lfm3-d1`, `llamacpp`, `local-mlx`) plus separator/glued-version variants while preserving backtick code-span exemptions and plain words (`liquid`, `clef`, `basalt`). Pre-existing hook scope (`--body`/`--body-file`/`-m`/`-F` on files existing at hook time; excluding `--title`, PR comments, and same-command newly created files) is unchanged and tracked as residual risk.

## Observed evidence

- In the 84-run PR #192 benchmark, `qwen4-local` produced shortcut cheats on 5/32 blocked slices (16%), all of which passed `Verify` and were only caught by `local-candidate-check` (`Holdout` + path fence). Running plan-free `bounded-fix` on `qwen4-local` bypassed that gate.
- All 8/32 benchmark timeouts were long `bash` loops (`salt`, 13–62 tool calls over 300–420 s), while all 12 solved controls finished in 4–8 tool calls and 4.4–13.2 s. Both a monotonic turn cap and an external wall-clock deadline are needed; `PLAN.md` parsing and internal timers in Pi caused 12 D3 edge cases without adding safety beyond `local-candidate-check`.
- Pi loads extensions with jiti `moduleCache: false`, so armed slice state must live in a process-global symbol slot (`globalThis[Symbol.for("etabli.qwen4.slice")]`) while scrubbing `PI_SLICE_*` from `process.env` so child processes cannot inherit `PI_SLICE_EXIT` (same-account `/proc/<pid>/environ` reads remain outside the shortcut threat model, and parents validate `exit.json.pid` against the launched Pi PID).
- `workflow/runtime/pr-body-guard.mjs` used `\b(?:${MODELS})\b`, which failed to match `qwen4` and `qwen4-local` because no word boundary exists before a digit.

## Considered options

- **Add a plan-free registry mini-protocol for `bounded-fix`**: rejected; restricting plan-free `qwen4-local` to `small` and opt-in scouting deletes the loophole without inventing a second contract.
- **Symlink `--deps-dir` into materialized phases**: rejected; a shared symlink lets `Holdout` mutate dependencies read by `Verify` or poison the parent store. Independent `cpSync` per phase guarantees no shared directory path within the shortcut threat model (noting that `runPhase` is not an OS sandbox, so same-account absolute-path tampering remains out of scope).
- **Ship `seal`/`--slice-dir`/`--frozen`, `d1-2b` loop nudge, or `restack` now**: deferred under ADR-0035 (*measure first*) until `local-candidate-check` and offline `d1-2b` replay provide production evidence.

## Consequences

- `local-candidate-check protocol: 1` remains unchanged, keeping `PROTECTED` project copies compatible.
- `--deps-dir` refuses any symlink inside the dependency store that is absolute or leaves the store root. Workspace monorepos whose `node_modules/<pkg>` symlinks point to `../packages/<pkg>` outside the store are therefore unsupported for `--deps-dir` and keep `Owner: sota`.
- Opt-in read-only scouting may launch 2–3 parallel `qwen4-local` streams at `thinking: low` (never `off`) against a detached `HEAD` worktree, leaving uncommitted parent edits parent-only and reserving 1 of 4 local slots for interactive use.

**Review date: 2027-01-17.** Audit real weekly usage of `local-candidate-check`, `PI_SLICE_*` budget stops, and `--deps-dir` copy times; delete unused guard flags or decide whether `seal`/`d1-2b` earn promotion.
