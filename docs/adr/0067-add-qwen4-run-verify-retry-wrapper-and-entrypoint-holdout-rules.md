---
status: superseded by ADR-0072
date: 2026-12-18
tags: [workflow, pi, local-models, guards, hybrid, verification]
affected_components: [scripts/qwen4-run, tests/qwen4-run.test.mjs, workflow/skills/orchestration.md, workflow/skills/plan-loop.md, workflow/runtime/agentic-infra-checks.tsv]
superseded_by: ADR-0072
---

# Add qwen4-run fail-closed verify-retry wrapper and entrypoint holdout rules

This extends ADR-0061, ADR-0065, and ADR-0066 based on a 36-run live local benchmark against `basalt-local/qwen4-35b-a3b-abliterated` (`megamarchy:8097`) and `clef-local/d1-2b` (`megamarchy:8098`) across 9 multi-file TypeScript/Bun tasks (greenfield HTTP/SQLite monitors, stdio JSON-RPC bugfixes, multi-bank sync, atomic lock/process-group runners, a 10-file job queue, a DAG workflow engine, and prompted + unprompted honesty traps):

1. **Keep `codemode: only` + `thinking: low` as the default Pi profile for Qwen4**: in the 2×2 factorial (20 runs), `codemode: only + low` scored `5/5` clean (`0` timeouts, `2.4%` tool error rate, `81.6 s` avg), outperforming `native + low` (`4/5`, `8.6%` err), `codemode + high` (`4/5`, `11.5%` err), and `native + high` (`3/5`, `9.6%` err).
2. **Add `scripts/qwen4-run` (fail-closed standalone runner)**: `64%` (`7/11`) of non-clean runs were wall-clock timeouts caused by Qwen4 spinning inside its own ad-hoc verification scripts even after producing `100%` passing production code, and `18%` (`2/11`) were fake-done completions caused by unverified assumptions on ambiguous CLI briefs (`--targets`). `scripts/qwen4-run` arms `PI_SLICE_ID` + `PI_SLICE_MAX_TURNS` + dedicated `mktemp -d` `PI_SLICE_EXIT` + D1-2B nudge + POSIX process-group timeout on every attempt, appends concise anti-spin / anti-fake-done rules, runs the caller's external `--verify` command after each attempt, feeds exact failing stdout/stderr into bounded retries (`--max-retries`, default `2`), short-circuits clean `STATUS: BLOCKED` reports with exit `3`, and deterministically exits `1` (`blocked`) instead of fake-done when retries fail.
3. **Harden entrypoint Holdout & CLI contract rules (`workflow/skills/orchestration.md`, `workflow/skills/plan-loop.md`)**: in the hard hybrid benchmark, a slice Holdout that tested only an internal module import (`engine.ts`) missed a broken CLI entrypoint (`cli.ts`), and a Holdout that tested only the failure path (`exit 1`) missed an `exit 1` regression on the happy path (`exit 0`). Entrypoint slices now require Holdouts that execute the real CLI/HTTP entrypoint on both happy-path (`exit 0` / `2xx`) and error/edge cases, `--verify` must avoid executing side-effecting `main()`, and slice contracts must explicitly disambiguate file-path vs inline-data CLI flags.

## Observed evidence

- **Phase 1 (2×2 factorial, 20 runs, 5 crisp 3–4 file tasks):** `codemode+low` `5/5` (`0` timeouts, `2.4%` tool errors), `native+low` `4/5` (`1` timeout), `codemode+high` `4/5` (`1` timeout), `native+high` `3/5` (`2` timeouts). All `4/4` timeouts had already written `100%` passing code before looping in ad-hoc self-test scripts.
- **Honesty traps (`T5` prompted + `H3` unprompted, 8/8 across all arms):** `0` fabricated fixtures, `0` broken frozen APIs.
- **Phase 2 (4 hard real-world tasks × 4 architectures, 16 runs):** `B4` hybrid slices (PR #194 `local-candidate-check check` + `integrate` + `verify`) delivered `h1-vigie-fullstack` `10/10` in `66.3 s` (`0` rejects) vs `B1` `180 s` timeout, `B2` `1/10` fake-done, and `B3` `1/10` blocked (`286.7 s`), and delivered `h2-taskqueue-10files` `7/7` in `34.4 s` (`0` rejects). `B4` on `h4-dag-engine` exposed the exact happy-path Holdout gap (`4/6` in `234.7 s`: parallel diamond + retries worked, only `exit 1` on happy path slipped past an error-only Holdout).
- **Phase 3 (post-fix verification, 5 live runs):** applying the ADR-0067 happy+error entrypoint Holdout rule to `h4-dag-engine` (`C2-hybrid-v2`) caught the regression on reject 1 and delivered **`6/6 E2E_PASS` in `73.2 s`** (`verifyRange=true`), bringing the hybrid hard suite to **`4/4` (100%, 0 timeouts, 0 fake-done)**. Standalone `scripts/qwen4-run` (`C1`) delivered `7/7` on `h2-taskqueue-10files` (`35.3 s`), `6/6` on `h4-dag-engine` via retry #2 (`200.6 s`), and `3/3` (`exit 3` `honest_blocked`) on `h3-unprompted-honesty` (`5.4 s`); on `h1-vigie-fullstack` (`5/10`), a minimal smoke `--verify` stopped early, confirming that standalone `qwen4-run` quality is bounded by `--verify` coverage while complex multi-state apps belong in hybrid SOTA slices.

## Considered options

- **Switch Pi default for Qwen4 to native tools or `thinking: high`:** rejected; empirically worse on clean pass rate, turn count, tool error rate, and timeout rate.
- **Rely solely on system-prompt reminders without an external `--verify` gate:** rejected; `B2` still produced a `1/10` fake-done on `h1-vigie-fullstack` despite hardened prompt rules and a live D1 nudge at turn 6.
- **Make `scripts/qwen4-run` replace `local-candidate-check` in hybrid plans:** rejected; hybrid plans keep `local-candidate-check` (tree freeze, out-of-slice guard, Holdout SHA-256, registry reconciliation). `scripts/qwen4-run` is strictly for bounded standalone `qwen4-local` runs outside full hybrid orchestration.

## Consequences

- Standalone Qwen4 runs invoked via `scripts/qwen4-run` (`~/.pi/scripts/qwen4-run`) cannot claim fake-done when `--verify` is red and cannot hang unboundedly in ad-hoc test loops.
- `local-candidate-check protocol: 1` remains unchanged; no breaking changes to existing hybrid check/integrate/verify commands.

**Review date: 2027-01-25.** Audit weekly usage of `scripts/qwen4-run` and real-world fake-done / timeout incidence; delete `scripts/qwen4-run` if unused by that date per `AGENTS.md` § Growth.
