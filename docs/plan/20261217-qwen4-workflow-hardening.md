# Implemented: Harden Qwen4 hybrid workflow, launch-env slice budget guard, candidate check isolation, and opt-in parallel scouts

## Metadata
- Archived: 2026-12-17
- Source plan: `PLAN.md` — Harden Qwen4 hybrid workflow, launch-env slice budget guard, candidate check isolation, and opt-in parallel scouts
- Source plan SHA-256: `504d63475b56fcbb584fa279b9a57c4e8f3cd63eae2aa9bed2e92f1d4e9e4e2d`
- Status: IMPLEMENTED
- Tier: high-risk; review: full
- Commit / branch: `feat/qwen4-workflow-hardening` (`97c6c4f45be7eb3ebe356583dea997d083e331dd`, base `874b62e4`)
- Workflow initiative: `qwen4-workflow-hardening`

## Outcome
- Closed three concrete PR #192 gaps:
  1. Hardened `workflow/runtime/pr-body-guard.mjs` (`MODELS`, `MODEL_NAME`, `COMMIT_ATTRIBUTION`) to reject versioned/glued/separator variants of non-Claude model families (`gpt`, `glm`, `deepseek`, `mistral`, `gemini`, `grok`, `kimi`, `qwen4`, `qwen4-local`, `qwen4local`, `qwen4b`, `qwen3.6`, `llama3`, `gemma`, `gemma4`) and local stack providers (`basalt-local`, `clef-local`, `d1-2b`, `LiquidAI`, `Liquid AI`, `lfm3`, `lfm3-d1`, `llamacpp`, `local-mlx`) in work-org commits and PR bodies while preserving backtick code-span exemptions and plain words (`liquid`, `clef`, `basalt`).
  2. Extended `scripts/local-candidate-check check` to fence `--holdout` and `--contract` outside every worktree of the repository (`outsideCheckout` + `resolveExternal` preserving missing-path existence before lexical collapse + `realpathSync.native` inside `real()`).
  3. Restricted plan-free `qwen4-local` in `workflow/spec.md` and `workflow/skills/orchestration.md` to `small` tasks and opt-in scouting (`bounded-fix` runs on SOTA or via a hybrid plan with `local-candidate-check`).
- Shipped reload-safe launch-env slice budget enforcement in `pi/extensions/qwen4-tool-loop-guard.ts` (`PI_SLICE_ID`, `PI_SLICE_MAX_TURNS` 1..1000, `PI_SLICE_EXIT`): armed state persisted across jiti reloads in `globalThis[Symbol.for("etabli.qwen4.slice")]`, immediate `process.env` scrub, fail-open on malformed env or occupied exit path (including dangling symlinks via `lstatSync`), unified `stop` slot (`LOOP_REPEAT | LOOP_EMPTY | SLICE_BUDGET`), single `appendEntry` + `ctx.abort()` per stop, exclusive `wx` `pi-slice-exit/1` JSON with `pid` and `startedAt` + stderr diagnostic on write error, TUI status, and complete parent decision table in `workflow/skills/orchestration.md`.
- Added per-phase isolated `--deps-dir <src>:<rel-target>` to `scripts/local-candidate-check check` under unchanged `local-candidate-check protocol: 1`: refuses `src` inside or containing any checkout/`--out`/`TMPDIR`, refuses absolute/escaping symlinks, case-folded collisions, and special files inside `src`, checks all four escape views (`treeEscapes`: standalone/combined x folded/exact) on both `tree` and `base`, distinguishes base collisions (exit 2) from candidate-added collisions (`deps-collision:` exit 1), records `deps` in `record.json`/`record.md`, and copies independently per phase via `cpSync` with zero patch/tree leak.
- Codified opt-in parallel read-only Qwen4 scouting (`thinking: low`, 2–3 streams on detached `HEAD`) in `workflow/skills/orchestration.md` and `workflow/skills/implementation-loop.md`, recorded `docs/adr/0065-harden-qwen4-slice-budget-and-local-candidate-isolation.md` (indexed in `docs/adr/README.md`, review date `2027-01-17`), and aligned `docs/research/20261217-qwen4-workflow-optimization-deep-dive.md`.

## Context
- `docs/research/20261217-qwen4-workflow-benchmark.md`: Qwen4 `thinking: low` scored 102/102 in scouting and 12/12 on solvable slices; 5/32 blocked slices (16%) cheated past `Verify` and were caught only by `local-candidate-check`, while 8/32 (25%) timed out in long `bash` loops (`salt`).
- `pi/node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/loader.js:508-509`: Pi loads extensions with jiti `moduleCache: false`, requiring process-global storage for armed slice state across reloads while keeping unarmed fixture state per `register()` closure.
- `workflow/runtime/pr-body-guard.mjs:18,24`: `\b(?:${MODELS})\b` missed `qwen4` and `qwen4-local` because no word boundary exists before a digit or underscore.

## Decisions
### Launch-env slice budget + external wall-clock deadline (replacing D3)
- Context: The prior D3 design parsed `PLAN.md` and ran internal timers inside Pi, producing 12 edge cases.
- Choice: Pass `PI_SLICE_ID`, `PI_SLICE_MAX_TURNS` (default `12`), and `PI_SLICE_EXIT` (in a dedicated `mktemp -d` outside any run/Holdout dir), scrub from `process.env`, persist armed state in `globalThis[Symbol.for("etabli.qwen4.slice")]`, pair with external `timeout -s TERM -k 15` (or T3 `task_cancel`), and always run `local-candidate-check check` first after any terminal signal.
- Rejected options: `PLAN.md` JSON parsing, internal Pi wall-clock timers, fail-closed on `PROTECTED` copies.
- Rationale: Eliminates all 12 D3 edge cases while keeping safety inside `local-candidate-check`.
- Consequences: Same-account `/proc/<pid>/environ` reads remain outside the shortcut threat model; parents verify `exit.json.pid`.

### Per-phase `cpSync` for `--deps-dir` under `protocol: 1`
- Context: Materialized `git checkout-index` trees lacked `node_modules`, blocking JS/TS repos.
- Choice: Copy verified parent-held stores independently into `holdout-checkout/<rel-target>` and `verify-checkout/<rel-target>` via `cpSync(..., { recursive: true, preserveTimestamps: true, verbatimSymlinks: true })` after freezing the candidate tree and running 4-view `treeEscapes` on both `tree` and `base`.
- Rejected options: Symlinking the parent store into phases (shared mutable state between Holdout, Verify, and parent store); `protocol: 2` breaking `PROTECTED` copies.
- Rationale: Preserves per-phase path isolation without OS sandboxing (`runPhase` is not an OS sandbox) and keeps `protocol: 1` backwards-compatible.
- Consequences: Workspace monorepos with relative `node_modules/<pkg>` symlinks leaving the store are unsupported for `--deps-dir` and keep `Owner: sota`. Measured `pi/node_modules` (199 MiB, 17,905 files) copy time into `/tmp` tmpfs: `1504 ms`.

### Deferrals under ADR-0035 (*measure first*)
- Context: Research proposed `seal`/`--slice-dir`/`--frozen`, `clef-local/d1-2b` nudge (PR 5), and `restack`/`hybrid-small`/`reserveTokens` (PR 6).
- Choice: Defer all three until production usage and an authenticated offline `d1-2b` replay provide empirical GO evidence.
- Rejected options: Shipping unmeasured CLI subcommands or uncalibrated classifier extensions immediately.
- Rationale: Obeys `AGENTS.md` weekly-use and measure-first bars.
- Consequences: Review date set in ADR-0065 for `2027-01-17`.

## Accepted Drift
- Original plan/spec: AC-1 named `qwen`, `llama`, `gemma` and local stack providers; D1/D2 review widened version suffixes uniformly to `glm`, `deepseek`, `mistral`, `gemini`, `grok`, `kimi` and widened provider separators to `(?:[-_.]|\s+)?`.
- Implemented reality: All non-Claude model families in `MODELS` accept version/glued suffixes, and `orchestration.md` + `ADR-0065` were updated to match.
- Why accepted: Eliminated asymmetric regex gaps discovered by cross-family Threat Hunter and Code-Diff Adversary without false positives on valid neighbors.

## Validation Evidence
- `bun test pi/extensions/__tests__/pr-body-guard.test.ts pi/extensions/__tests__/qwen4-tool-loop-guard.test.ts`: `78 pass, 0 fail` (53 + 25).
- `(cd pi && bun run typecheck)`: exit `0`.
- `node --test tests/local-candidate-check.test.mjs`: `70 pass, 0 fail`.
- `bash tests/entry-chain-budget-smoke.sh`: `PASS: entry-chain budget (155/330 lines, 13186/15000 bytes)`.
- `bash tests/workflow-contract-coverage-smoke.sh`: `workflow contract coverage smoke test: ok`.
- `node scripts/validate-adrs`: `ADR validation ok: 65 record(s), next ADR-0066.`
- Host `/usr/bin/pi` (1.9.0) `timeout -s TERM -k 5 2` detached `sleep 30` smoke: `exit: 124`, `childAlive: false`.
- `pi/node_modules` `cpSync` measurement: `1504 ms` (199 MiB, 17,905 files).
- `perl -e '$SIG{HUP} = "DEFAULT"; exec @ARGV' env AGENTIC_INFRA_JOBS=4 scripts/verify-agentic-infra full`: `SUMMARY: 51/51 checks passed` (exit `0`, `10m11s`).
- `simplify: clean`; `quality: pass`; `mutation: unavailable (linux has no sandbox-exec)` + 4/4 manual defeating-mutation counterexamples killed (`1a-prime`, `2i`, `1c`, `3a`).
- Cross-family review (author `google` / `gemini-4-neon`):
  - Plan Adversary R1–R4 (`claude-opus-5-5`, `anthropic`, `t3/claudeAgent`): R4 `Verdict: READY` (`dff41d19…14e8`).
  - Hunters T1/T2/D1/D2 (`claude-opus-5-5`, `anthropic`, `t3/claudeAgent`): Logic `GO WITH NOTES`, Spec 0 high/0 medium, Threat `GO WITH NOTES` (0 high).
  - Code-Diff Adversary T1/T2/D1/D2/D3 (`gpt-6.3-astra`, `openai`, `t3/codex`): D3 **`Verdict: GO`** (`No findings.`, `97c6c4f4`, patch SHA-256 `2fb46be0…9fe3`).

## Follow-up State
- Remaining risks:
  - Pre-existing `pr-body-guard.mjs` hook scope covers `--body`/`--body-file`/`-m`/`-F` on files existing at hook time; `--title`, PR comments, and same-command newly created body files remain pre-existing residual scope (documented in ADR-0065).
  - Blocking bare `gemma` in work-org text also blocks the given name "Gemma" outside code spans.
  - `runPhase` is not an OS sandbox (same-account absolute-path tampering and `/proc/<pid>/environ` reads remain outside the shortcut threat model).
  - Automated `mutation-probe.mjs` is unavailable on Linux (`no sandbox-exec`).
- Parking lot:
  - Remote `megamarchy` manual tuning (outside repo): set `--threads 4`, `Nice=10`, `CPUWeight=50` on `llama-server :8098` systemd unit.
  - Authenticated offline `d1-2b` replay on benchmark traces (prerequisite for PR 5).
  - `seal`/`--slice-dir`/`--frozen`, `restack`, `hybrid-small`, `reserveTokens: 196608` (revisit at ADR-0065 review date `2027-01-17`).
- Superseded docs/specs: Amends `docs/adr/0063-support-hybrid-sota-planning-with-local-qwen4-implementation-and-read.md` on plan-free `bounded-fix` and `SLICE_BUDGET`.
- Next links: `docs/adr/0065-harden-qwen4-slice-budget-and-local-candidate-isolation.md`, `docs/research/20261217-qwen4-workflow-optimization-deep-dive.md`.
