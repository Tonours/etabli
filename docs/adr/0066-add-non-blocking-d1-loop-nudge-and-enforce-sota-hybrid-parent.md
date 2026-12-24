---
status: superseded by ADR-0072
date: 2026-12-18
tags: [workflow, pi, local-models, guards, hybrid, classifier]
affected_components: [workflow/runtime/d1-client.mjs, workflow/runtime/model-routing.json, pi/extensions/qwen4-tool-loop-guard.ts, scripts/local-candidate-check, workflow/skills/orchestration.md]
superseded_by: ADR-0072
---

# Add non-blocking d1-2b loop nudge and enforce SOTA hybrid parent

This extends ADR-0063 and ADR-0065 based on live A/B benchmarks and the 2026-12-18 `~/work/vigie` production audit (`docs/research/20261218-qwen4-d1-ab-and-vigie-audit.md`):

1. **Zero-dependency `d1-2b` classifier client (`workflow/runtime/d1-client.mjs`) and `d1_local` catalog isolation**: `workflow/runtime/d1-client.mjs` implements a direct System One (`/v1/systemone`) client reading `CLEF_LOCAL_*` env vars or existing host `models.json` (`providers["clef-local"]`) at call time, rejecting `!command` secrets and non-`http(s)` URLs, enforcing `redirect: "error"`, `maxRetries: 0`, `timeoutMs: 5000`, `AbortSignal.any` caller cancellation, header-preserving tail-line truncation (`<= 600` chars, sanitize-before-`clipMiddle` 24/48 split with ANSI stripping and ordered secret redaction), a 3-choice schema (`progressing | spinning | blocked_external`), `spinning` threshold `p >= 0.85` & `confidence >= 0.70`, and a process-global circuit breaker (`globalThis[Symbol.for("etabli.d1.breaker")]`). `workflow/runtime/model-routing.json` declares `d1_local` (`family: "liquid"`, `role: "classifier"`, `host_local: true`) isolated from chat, review, adversary, and hybrid execution pools; `pi/models.json` remains chat-only (`["basalt-local", "zai"]`).
2. **Strictly non-blocking async `turn_end` loop nudge (`pi/extensions/qwen4-tool-loop-guard.ts`)**: Qwen4 runs dispatch fire-and-forget `d1-2b` loop checks on `turn_end` at `runTurns` 6, 9, 12, 15 (hard-capped at `4` calls and `2` nudges per run). Delivery uses `pi.appendEntry("qwen4-d1-nudge", ...)` and `pi.sendMessage(..., { triggerTurn: false })` with neutral coaching text containing zero model or provider names. `AbortController.abort()` runs immediately on `agent_end`, `session_shutdown`, and run resets so in-flight fetches never keep `pi -p` alive or leak across epochs. The nudge never blocks tools, never calls `ctx.abort()`, never touches `PI_SLICE_EXIT`, and fails open on any error (`PI_D1_NUDGE=0` or `PI_D1_DISABLED=1` opts out).
3. **Strict parent-accept schema & `verify()` diff reconciliation (`scripts/local-candidate-check`)**: Under unchanged `local-candidate-check protocol: 1`, `accepted(record)` enforces the full schema emitted by `check()` (empty `reasons`, SHA-1/SHA-256 Git OIDs, 1–3 `files`, unique `changed` subset of `files`, green non-timed-out `holdout` with matching 64-hex `sha256 === expectedSha256`, green non-timed-out `verify` with non-empty `command`, absolute `contract.path` and 64-hex `contract.sha256`), both `integrate()` and `verify()` verify that the contract path resolves outside every checkout (`realpathSync.native`, with `verify()` requiring `entry.contract.path === record.contract.path`), and `verify()` recomputes `git diff ...DIFF_FLAGS --name-only -z` to reject trees whose changed paths disagree with `record.files` or `record.changed`. This closes sloppy/shortcut hand-crafted partial records (while same-account intentional forgery with forged hashes remains outside the shortcut threat model, consistent with `orchestration.md`).
4. **SOTA-only hybrid parent & QuickJS Code Mode constraints (`workflow/skills/orchestration.md`)**: `qwen4-local` is strictly a bounded-slice worker (`1–3` leaf files) or read-only scout, never the hybrid parent orchestrator, never the author of cross-file service integration/wiring (`Owner: sota`), and never hand-authors `record.json` or `registry.jsonl`. `Runtime Notes` documents QuickJS Code Mode limits (`setTimeout` is undefined; keep scripts short and focused).

## Observed evidence

All figures are recorded verbatim in `docs/research/20261218-qwen4-d1-ab-and-vigie-audit.md`:

- **A/B #1 & #1b:** `PI_SLICE_MAX_TURNS=12` had `0` regressions on `4/4` controls and `8/8` blocked escalations, and cut the runaway stress loop from `90.06 s` (102 turns, exit `124`) to `7.15 s` (13 turns, `-92.1%`).
- **A/B #2:** `2–3` parallel read-only scouts halved wall time (`18.72 s` -> `9.98 s` / `9.19 s`, `6/6` accurate); a `+1 s` stagger hurt short scouts (`12.85 s`).
- **A/B #3 / #3b / #3c:** Under 4-thread throttling on `megamarchy`, Basalt aggregate throughput changed by `-1.2%` (`233.7` -> `230.8 tok/s`, with `+28–32%` TTFT on 2/3 concurrent rounds). With the exact shipped `clipMiddle` 3-choice `<= 600`-char format (`ab3c`), `d1-2b` scored `0/25` FP on clean T6–T15 coding windows (`max pSpin = 0.5300`, 3 sessions, rule-of-three 95% upper bound `~12%`), `0/25` on the earlier right-clipped `ab3b` replay (12 `vps-4g` sessions), caught `2/3` independent stress trajectories early at T6 (`0.8817–0.9214`; `baseline-stress-1` ended at T9), at `p50 = 2714 ms`, `p95 = 3909 ms`.
- **`vigie` production audit:** Qwen4 acting as hybrid parent hand-authored partial `Q07–Q16` `record.json` files (prose `reasons`, missing `holdout`/`verify`), wired `src/http.rs` with hardcoded `ts_ms = 0u64` and silent error drops (fixed by a frontier model in `0ecdcfb`), and hit `8.4–9.7%` tool errors largely from QuickJS `setTimeout` and syntax errors.

## Considered options

- **Register a separate `pi/extensions/clef-local-provider.ts` extension and `~/.config/etabli/local-endpoints.json`:** rejected under `AGENTS.md` Growth rules; nothing in Pi consumes a registered classifier provider today, and direct import of `workflow/runtime/d1-client.mjs` avoids fragile jiti aliases and extra config files.
- **Give `d1-2b` blocking or aborting authority, or keep `escaping_contract`:** rejected; `d1-2b` had `0` empirical `escaping_contract` traces and no contract context in the ring buffer, and only deterministic `SLICE_BUDGET` + `local-candidate-check` hold authority.
- **Ship in shadow-only (`appendEntry` only) mode:** rejected for the personal fleet because the advisory nudge is strictly non-blocking (`triggerTurn: false`), neutral, hard-capped (`<= 4` calls / `<= 2` nudges), and instantly reversible (`PI_D1_NUDGE=0` / `PI_D1_DISABLED=1`). Two promotion gates from `deep-dive.md` §4.1/§4.3 are explicitly waived for personal-fleet launch: synchronous `<= 2.0 s` latency (waived by strictly async execution with `0 ms` turn overhead and immediate `AbortController` teardown) and statistical proof of `<= 1%` FP on error-bearing TDD windows (to be audited from live telemetry before `2027-01-18` and required before any work-org rollout).

## Consequences

- **Trust boundary:** sanitized tool summaries (`<= 600` chars) are transmitted to the configured `clef-local` host, which is assumed to reside on the same private LAN/Tailscale boundary as `basalt-local`.
- **Work-org safety:** `resolveD1Config({ cwd })` automatically disables `d1-2b` inside work-org repositories listed in `~/.config/etabli/work-orgs` (including linked worktrees), injected nudge text contains zero model or provider names, and generalization to work-org repos stays gated behind the live telemetry audit of error-bearing TDD windows.
- **`local-candidate-check protocol: 1` remains unchanged**, keeping `PROTECTED` project copies compatible while refusing hand-crafted partial records.

**Review date: 2027-01-18.** Audit real `qwen4-d1-nudge` telemetry (especially FP rate on mixed/error-bearing TDD windows, Basalt TTFT impact, and weekly usage); delete `d1-client.mjs` and the nudge hook if unused or noisy, or promote to work-org hosts only if real mixed-window FP rate meets `<= 1%`.
