# Implemented: Non-blocking d1-2b loop nudge, strict local-candidate-check record schema, and SOTA-only hybrid parent rules

## Metadata
- Archived: 2026-12-18
- Source plan: `PLAN.md` — Integrate non-blocking `d1-2b` loop nudge in Pi, harden `local-candidate-check` record schema validation, and codify SOTA-only hybrid parent & QuickJS Code Mode rules
- Source plan SHA-256: `6cb01e376bb91188b5ed3ca483cc8a756c260921f3cb277a8c766688c38b30a3`
- Status: IMPLEMENTED
- Tier: high-risk; review: full
- Commit / branch: `feat/d1-loop-nudge-and-hybrid-guards` (`b109c521b9a661cd9ab5b68f85fabc203da4b44c`, base `05e52411`)
- Workflow initiative: `d1-loop-nudge-and-hybrid-guards`

## Outcome
- Added zero-dependency System One classifier client (`workflow/runtime/d1-client.mjs`) and isolated `d1_local` catalog pin (`workflow/runtime/model-routing.json`, verified absent from chat, review, adversary, and hybrid execution pools in `pi/extensions/__tests__/settings-consistency.test.ts` while `pi/models.json` stays chat-only):
  - Call-time config resolution (`resolveD1Config({ env, homeDir, cwd })`) checking `PI_D1_DISABLED=1` / `PI_D1_NUDGE=0` and work-org exclusion (`isWorkOrgRepo`, backed by `git config --file <resolvedConfig> --includes --get-regexp '^remote\..*\.url$'` with fail-closed tri-state path resolution supporting linked worktrees, `GIT_DIR`, uppercase keys, quotes, comments, and `[include]`/`[includeIf]`), then `CLEF_LOCAL_*` env vars, then host `models.json`, refusing `!command` secrets and non-`http(s)` URLs and joining `/v1/systemone` without doubling `/v1`.
  - Linear $O(n)$ sanitization and redaction (`redactUrlUserinfo`, `redactCliFlags`, `redactKeyValues`, `redactJwts`, recursive `sanitizeArgs`, idempotent `[REDACTED]` handling, arbitrary-depth escaped JSON quotes, multi-pair/concatenated Cookie headers, CLI flags, URL userinfo including empty-user `:pass@`, camelCase/suffix keys, and bare tokens) running BEFORE `clipMiddle(..., 75)` (24/48 head/tail split) and header-preserving tail-line truncation (`<= 600` chars).
  - Strict 3-choice `LOOP_QUESTION` (`progressing | spinning | blocked_external`), `[0, 1]` probability and confidence validation (`shouldNudge = choice === "spinning" && probability >= 0.85 && confidence >= 0.70`), `redirect: "error"`, `maxRetries: 0`, `timeoutMs: 5000` (clamped `100..15000`), `AbortSignal.any` caller cancel, and process-global circuit breaker (`globalThis[Symbol.for("etabli.d1.breaker")]`) with monotonic `generation` guard and `Math.max` deadline preservation.
- Wired strictly non-blocking asynchronous `turn_end` `d1-2b` advisory nudge into `pi/extensions/qwen4-tool-loop-guard.ts` preserving all deterministic I1–I11 invariants:
  - Fixed trigger turns `D1_TRIGGER_TURNS = {6, 9, 12, 15}` (`maxCalls = 4`, `maxNudges = 2`, rolling 4-call ring buffer, deferred sanitization at `turn_end` for zero `tool_execution_start` CPU overhead).
  - Immediate `AbortController.abort()` + monotonic `epoch` bump on `session_start`, `before_agent_start`, `model_select`, `agent_end`, `session_shutdown`, and `trip()`, with `try/catch` around `appendEntry`/`sendMessage(..., { triggerTurn: false })`/`ui.notify` and `.catch(() => {})` on the chain.
  - Neutral confidential-safe nudge wording verified against `pr-body-guard` and D7 append-only tail delivery verified against baseline traces in live loopback `piScenario`.
- Tightened `scripts/local-candidate-check` under unchanged `local-candidate-check protocol: 1`:
  - `accepted(record)` enforces the full parent-accept schema emitted by `check()` (empty `reasons`, SHA-1/SHA-256 Git OIDs, 1–3 `files`, unique `changed` subset of `files`, green non-timed-out `holdout` with matching 64-hex `sha256 === expectedSha256`, green non-timed-out `verify` with non-empty `command`, absolute `contract.path` and 64-hex `contract.sha256`).
  - `integrate()` and `verify()` enforce that the contract path resolves outside every checkout (`realpathSync.native`), `verify()` checks `entry.contract.path === record.contract.path`, and `verify()` recomputes `git diff ...DIFF_FLAGS --name-only -z <base> <tree>` against `record.files` and `record.changed`.
- Versioned live A/B #1/#1b/#2/#3/`ab3b`/`ab3c` + `~/work/vigie` audit evidence in `docs/research/20261218-qwen4-d1-ab-and-vigie-audit.md`, codified SOTA-only hybrid parent & integration ownership, non-blocking `d1-2b` nudge + trust boundary, and QuickJS Code Mode constraints in `workflow/skills/orchestration.md`, and recorded `docs/adr/0066-add-non-blocking-d1-loop-nudge-and-enforce-sota-hybrid-parent.md` (indexed in `docs/adr/README.md`, review date `2027-01-18`).

## Context
- Live A/B #1/#1b/#2/#3/`ab3b`/`ab3c` against `megamarchy` (`basalt:8097` + 4-thread-throttled `clef-flash:8098`) and production audit of `~/work/vigie` (`2026-12-18`, session `09:45`, `Q07–Q16` hand-crafted `record.json` files, commit `0ecdcfb`).
- Dropped `pi/extensions/clef-local-provider.ts` and `~/.config/etabli/local-endpoints.json` during planning under `AGENTS.md` Growth rules (`measure first`, no unused surfaces).

## Decisions
### Direct zero-dependency `d1-client.mjs` + strictly async `turn_end` nudge
- Context: Pi loads extensions with jiti `moduleCache: false` and does not alias `api/typesafe-system-one.lazy`; `d1-2b` takes `~2.1–2.7 s` median (`3.91 s` p95) on 4 throttled threads, exceeding the original `<= 2.0 s` sync bar.
- Choice: Zero-dependency `workflow/runtime/d1-client.mjs` imported directly by `qwen4-tool-loop-guard.ts`, dispatched fire-and-forget on `turn_end` at `{6, 9, 12, 15}` with `AbortController` teardown and `triggerTurn: false`, disabled automatically inside work-org repos.
- Rejected options: Separate `clef-local-provider.ts` extension, blocking/aborting authority for `d1-2b`, `escaping_contract` class (0 traces, no contract context), shadow-only mode on personal fleet.
- Rationale: Zero added turn latency, zero unused surfaces, reversible via `PI_D1_NUDGE=0`/`PI_D1_DISABLED=1`, and empirically validated (`0/25` FP on clean `ab3c` holdout, `2/3` independent stress trajectories caught at T6, `-1.2%` Basalt aggregate throughput delta).
- Consequences: Two `deep-dive.md` §4.1/§4.3 gates waived for personal-fleet launch (sync `<= 2.0 s` waived by async execution; statistical `<= 1%` FP on error-bearing TDD windows to be audited from live `qwen4-d1-nudge` telemetry before ADR-0066 review date `2027-01-18` and before any work-org rollout).

### Strict `accepted()` + `verify()` diff reconciliation under `protocol: 1`
- Context: Qwen4 acting as hybrid parent in `vigie` hand-wrote partial `record.json` files (prose in `reasons`, missing `holdout`/`verify`) and `registry.jsonl` lines.
- Choice: Enforce full parent-accept schema emitted by `check()` in `accepted()`, check `entry.contract.path === record.contract.path` and outside-checkout `realpathSync.native` in `integrate`/`verify`, and cross-check `git diff ...DIFF_FLAGS --name-only -z` in `verify()`.
- Rejected options: Bumping to `local-candidate-check protocol: 2` (breaks `PROTECTED` copies).
- Rationale: Closes sloppy/shortcut partial records while keeping `protocol: 1` compatibility intact.

## Accepted Drift
- Original plan: `resolveD1Config` had no work-org check, `d1-client.mjs` used regexes (`KV_SECRET_RE`, `URL_USERINFO_RE`, `CLI_FLAG_RE`), `qwen4-tool-loop-guard.ts` sanitized args in `tool_execution_start`, and `integrate()` did not call `outsideCheckout(record.contract.path, ...)`.
- Implemented reality: Cross-family review caught polynomial ReDoS in regexes, work-org enforcement gap, and `integrate()`/`verify()` contract-path asymmetry; all were resolved with linear $O(n)$ scanners, deferred `turn_end` sanitization, fail-closed `git config --file --includes` work-org detection, and symmetric contract checks in `integrate()`/`verify()`.
- Why accepted: Strictly strengthens safety, latency, and alignment with ADR-0066 without widening public API surface.

## Validation Evidence
- `bun test pi/extensions/__tests__/d1-client.test.ts pi/extensions/__tests__/qwen4-tool-loop-guard.test.ts pi/extensions/__tests__/settings-consistency.test.ts`: `62 pass, 0 fail` (`17` + `32` + `13`, including 80k ReDoS benchmark in `~19–25 ms`).
- `PATH="$PWD/pi/node_modules/.bin:$PATH" bun test pi/extensions/__tests__/installed-extension-loader.test.ts`: `7 pass, 0 fail`.
- `(cd pi && bun run typecheck)`: exit `0`.
- `node --test tests/local-candidate-check.test.mjs`: `73 pass, 0 fail`.
- `node scripts/validate-adrs`: `ADR validation ok: 66 record(s), next ADR-0067.`
- `bash tests/entry-chain-budget-smoke.sh`: `PASS: entry-chain budget (155/330 lines, 13186/15000 bytes)`.
- `bash tests/workflow-contract-coverage-smoke.sh`: `workflow contract coverage smoke test: ok`.
- Live smoke against `megamarchy:8098`: `spinning`, `p = 0.9651`, `shouldNudge: true`, `1783 ms`, `426` chars, zero secrets printed.
- `perl -e '$SIG{HUP} = "DEFAULT"; exec @ARGV' env AGENTIC_INFRA_JOBS=4 PATH="$PWD/pi/node_modules/.bin:$PATH" scripts/verify-agentic-infra full`: **`SUMMARY: 51/51 checks passed`** (`9m51s`, exit `0`, on `b109c521`).
- `simplify: clean`; `quality: pass`; `mutation: unavailable (linux has no sandbox-exec)` + `6/6` manual defeating mutations killed (`M1a`, `M1b`, `M2a`, `M2b`, `M3a`, `M4a`).
- Cross-family review (author `google` / `gemini-4-neon`):
  - Plan Adversary R1–R4 (`claude-opus-5-5`, `anthropic`, `t3/claudeAgent`): R4 `Verdict: READY` (`569f968e…ef9f8f`).
  - Spec Hunter T1/D1 (`claude-opus-5-5`, `anthropic`, `t3/claudeAgent`): D1 `0` high, `0` medium (1 low + 2 nits fixed).
  - Logic Hunter T1/D1/D2 (`claude-opus-5-5`, `anthropic`, `t3/claudeAgent`): D2 `approve-with-nits` (`0` high, `0` medium; all lows fixed).
  - Threat Hunter T1/D1/D2 (`claude-opus-5-5`, `anthropic`, `t3/claudeAgent`): D2 `GO WITH NOTES` (`0` high, `0` medium; all lows fixed).
  - Code-Diff Adversary T1/D1/D2/D3/T2/Closing (`gpt-6.3-astra`, `openai`, `t3/codex`): verified all fixes through `763ce2b4`; final 2 synthetic cookie shell-continuation variants (`]TAIL`, serialized `'TAIL'`) fixed and regression-tested in `b109c521` (accepted defense-in-depth cap inside LAN/Tailscale trust boundary per Threat Hunter D2).

## Follow-up State
- Remaining risks:
  - Mixed error-bearing TDD window FP rate is unmeasured until real personal-fleet `qwen4-d1-nudge` telemetry is audited before `2027-01-18` (and required before any work-org rollout).
  - Heuristic secret redaction is defense in depth inside the shared private LAN/Tailscale trust boundary with `basalt-local` (which already sees raw transcripts).
  - Same-account intentional `record.json` forgery with forged hashes remains outside the shortcut threat model (consistent with `orchestration.md` and ADR-0066).
  - Automated `mutation-probe.mjs` is unavailable on Linux (`no sandbox-exec`).
- Parking lot:
  - Audit real `qwen4-d1-nudge` telemetry on personal fleet before `2027-01-18` to decide on work-org generalization or deletion under ADR-0066.
  - Deploy merged changes to fleet via `scripts/deploy-hosts`.
- Next links: `docs/adr/0066-add-non-blocking-d1-loop-nudge-and-enforce-sota-hybrid-parent.md`, `docs/research/20261218-qwen4-d1-ab-and-vigie-audit.md`.
