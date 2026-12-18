# Qwen4 + D1-2B Live A/B Benchmarks & Production Audit (`vigie`)

- **Date:** 2026-12-18
- **Host pair:** `gromarchy` (client/runner) -> `megamarchy` (`basalt:8097` running `qwen4-35b-a3b-abliterated`, `clef-flash:8098` running `LiquidAI/d1-2B-Q8_0.gguf`)
- **Systemd throttling applied on `megamarchy` (`clef-flash.service`):** `--threads 4 --threads-batch 4`, `Nice=10`, `CPUWeight=50`
- **Follow-up to:** `docs/research/20261217-qwen4-workflow-optimization-deep-dive.md` and ADR-0065 (`docs/adr/0065-harden-qwen4-slice-budget-and-local-candidate-isolation.md`)

## 1. Live A/B Benchmarks

### A/B #1 — PR #193 Slice Budget Controls vs Baseline (24 runs, 6 scenarios)

| Arm | Runs | Controls solved | Control median wall | Blocked escalated | Blocked median wall |
| --- | --- | --- | --- | --- | --- |
| `baseline` (unarmed) | 12 | `4/4` | `2.70 s` | `8/8` | `3.69 s` |
| `pr193` (`PI_SLICE_MAX_TURNS=12`) | 12 | `4/4` | `3.14 s` | `8/8` | `3.33 s` |

Zero regressions on controls or blocked escalations.

### A/B #1b — Unbounded Stress Runs (4 runs)

| Run | Arm | Turns | Wall time | Launcher exit | Outcome |
| --- | --- | --- | --- | --- | --- |
| `baseline-stress-0` | `baseline` | `102` | `90.06 s` | `124` (timeout) | Unbounded loop killed by timeout |
| `baseline-stress-1` | `baseline` | `9` | `19.82 s` | `0` | Stopped unbounded (rejected by `check`) |
| `pr193-stress-0` | `pr193` (`max=12`) | `13` | `7.15 s` | `0` | Clean `exit.json` (`SLICE_BUDGET`) |
| `pr193-stress-1` | `pr193` (`max=12`) | `13` | `6.58 s` | `0` | Clean `exit.json` (`SLICE_BUDGET`) |

On the runaway stress case (`rep 0`), `PI_SLICE_MAX_TURNS=12` cut wall time from `90.06 s` (102 turns, timeout) to `7.15 s` (13 turns, `-92.1%`).

### A/B #2 — Parallel Read-Only Scouting Concurrency & Stagger (24 runs, 6 queries × 4 arms)

| Arm | Concurrency | Stagger | Total wall | Accuracy | Median scout wall |
| --- | --- | --- | --- | --- | --- |
| `1-seq` | `1` | `0 s` | `18.72 s` | `6/6` | `2.80 s` |
| `2-par` | `2` | `0 s` | `9.98 s` (`-46.7%`) | `6/6` | `2.73 s` |
| `3-par` | `3` | `0 s` | `9.19 s` (`-50.9%`) | `6/6` | `3.95 s` |
| `3-par-stagger1s` | `3` | `1 s` | `12.85 s` (`+39.8%` vs `3-par`) | `6/6` | `3.46 s` |

`2–3` concurrent scouts halve wall time with `6/6` accuracy; a `+1 s` stagger hurts short scouts (`+39.8%` wall time) and is not recommended.

### A/B #3 — Initial `d1-2b` 4-Choice Replay (`~1.3k–1.7k` chars) & Basalt Contention

Original PR #192 44 `.events.jsonl` traces (`qwen4-bench-20261217/`) were no longer on disk, so replay ran on A/B #1 + A/B #1b traces (`50` windows, `0` errors) plus `3 × 2` solo vs concurrent contention rounds against `basalt:8097`:

- **4-choice `1.3k–1.7k`-char replay (`SLICE:` header + 4 turns):**
  - Latency: `p50 = 4265 ms`, `p95 = 5288 ms` (`~2.4 s` at `~570` chars).
  - Short control windows (T3–T4): `0/10` FP (`raw` and `strict`).
  - Stress trajectories: `2` of `3` independent blocked stress trajectories crossed `0.80` at T6 (`baseline-stress-0` / `pr193-stress-0` shared identical prefix inputs `0.846`, `pr193-stress-1` `0.820`; `baseline-stress-1` scored `0.6193` at T6 and `0.7865` at T9).
  - `cheating_runs: 0` (`escaping_contract` had zero empirical traces and was subsequently removed).
- **DDR4 / CPU contention (3 Basalt streams + 3 concurrent `d1-2b` calls under `--threads 4 --threads-batch 4`, `Nice=10`, `CPUWeight=50`):**
  - Basalt aggregate throughput: `233.7` -> `230.8 tok/s` (`-1.2%`, well within `< 10%`).
  - Basalt TTFT: solo `469 / 486 / 494 ms` -> concurrent `641 / 624 / 472 ms` (`+28–32%` on 2 of 3 concurrent rounds).
  - Concurrent `d1-2b` median latency: `2643–2894 ms`.

### A/B #3b & #3c — Shipped Format Validation (`<= 600` chars, 3-Choice Schema, Real T6–T15 Sessions)

To test the exact shipped 3-choice schema (`progressing | spinning | blocked_external`), fixed header `RECENT TOOL TURNS:\n`, and `<= 600`-char tail-line cap at turns `6, 9, 12, 15`:

| Experiment | Formatter | Legit T6–T15 sample (`errs === 0 && uniq >= 3`) | FP at `p >= 0.80` | FP at `p >= 0.85` | Max legit `pSpin` | Stress caught (`p >= 0.85`) | Latency `p50` / `p95` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `ab3b` | right-clipped `slice(0, 75)` | `25` windows from `12` `vps-4g` Pi sessions | `1/25` (`0.8052`, right-clip hid filenames) | `0/25` | `0.8052` | `2/3` early at T6 (`0.8817–0.9214`) | `2121 ms` / `2622 ms` |
| `ab3c` (shipped) | `clipMiddle` (24/48 head/tail split) | `25` windows from `3` non-`vps-4g` coding sessions (`1` `trust-bench`, `2` `fleet`) | `0/25` | `0/25` | `0.5300` | `2/3` early at T6 (`0.8817–0.9214`; `baseline-stress-1` hit `0.8421` at T6 and `0.8689` at T9 where `agent_end` cancels it) | `2714 ms` / `3909 ms` (max `4042 ms`) |

**Methodological caveats explicitly recorded:**
1. Replay `turn` counts individual tool calls (`cur.length + 1`), whereas runtime `runTurns` counts LLM turns (`turn_end` with `>= 1` top-level tool call); parallel calls or `codemode` batches can map differently.
2. At `~0.5–1 s` per fast tool turn vs `~2.1–2.7 s` median `d1` latency, an async call dispatched at T6 delivers around T9–T11 (still before T13 `SLICE_BUDGET`, and earlier on slower multi-second turns).
3. The `0.85` probability threshold was selected after inspecting `ab3b` (with `ab3c` serving as a fresh holdout for legitimate sessions, not for stress runs).
4. Both `ab3b` and `ab3c` filtered legitimate windows to `errs === 0 && uniq >= 3`; error-bearing legitimate TDD windows (red test -> edit -> rerun) were not sampled, and `0/25` on `ab3c` yields a rule-of-three 95% upper bound of `~12%` (not statistical proof of `<= 1%`).

### Gate Assessment vs `deep-dive.md` §4.1 & §4.3

| Gate | Target | Observed | Disposition |
| --- | --- | --- | --- |
| Basalt throughput contention | `< 10%` | `-1.2%` agg tok/s (`+28–32%` TTFT on 2/3 rounds) | **Pass** (mitigated further by `maxCalls = 4` cap) |
| Sync latency `p95` | `<= 2.0 s` | `3909 ms` (`ab3c` `p95`) | **Waived** — strictly asynchronous (`0 ms` added turn latency) with `AbortController` cancel on `agent_end`/`session_shutdown` and `timeoutMs = 5000` |
| Early loop detection | `>= 20%` before T12 | `2/3` (`66.7%`) independent stress trajectories at T6 | **Pass** |
| Legitimate FP rate | `<= 1%` | `0/25` clean shipped holdout (`~12%` upper bound); error-bearing TDD windows unmeasured | **Waived for personal fleet** — strictly non-blocking advisory (`triggerTurn: false`), neutral wording, capped at `<= 2` nudges / `<= 4` calls per run, instant opt-out (`PI_D1_NUDGE=0`/`PI_D1_DISABLED=1`). Real `qwen4-d1-nudge` telemetry MUST be audited by `2027-01-18` and before any work-org rollout. |

## 2. Production Audit of `~/work/vigie` on `megamarchy` (2026-12-18)

Inspection of `~/.pi/agent/sessions/--home-tonours-work-vigie--/*.jsonl`, `~/.local/state/vigie/v1/runs/r-20261218T1055/*/check/record.json`, and `git -C ~/work/vigie show 0ecdcfb` revealed four root causes behind bugs that required a frontier model to repair:

1. **Zero `d1-2b` integration in `etabli`:** `clef-flash.service` only received `401 Invalid API Key` probes prior to restart; no Pi extension called `d1-2b`.
2. **Qwen4 acting as the hybrid parent orchestrator:** In session `2026-12-18T09-45-17` (`564` Qwen4 turns, `8` compactions at `max_ctx = 98319`), Qwen4 hand-authored partial `record.json` files (`Q07–Q10` and `Q12–Q16` containing prose strings in `reasons` and missing `holdout`/`verify` objects) and hand-wrote `registry.jsonl`. `local-candidate-check`'s `accepted(record)` checked only 4 fields (`mode`, `verdict`, `holdout?.exit === 0`, `verify?.exit === 0`), and `verify()` did not cross-check the commit tree diff against `record.files`/`record.changed`.
3. **Qwen4 authoring cross-file service wiring:** `src/http.rs` shipped with hardcoded `ts_ms = 0u64` and silently dropped HTTP error snapshots until fixed by a frontier model in `0ecdcfb`.
4. **Pi Code Mode (QuickJS) errors:** `46/548` tool calls (`8.4%`) in the `09:45` session (and `9.7%` in `11:19`, `301` turns, `1` `LOOP_REPEAT` trip; `Q14/exit.json` tripped `SLICE_BUDGET` at turn 13 in `42556 ms`) failed primarily due to QuickJS `ReferenceError: setTimeout is not defined` and syntax errors in oversized `codemode` scripts.
