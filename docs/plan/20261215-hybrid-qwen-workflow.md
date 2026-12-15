# Implemented: Hybrid SOTA planning with local Qwen4 implementation and read-only SOTA advisory

## Metadata
- Archived: 2026-12-15
- Source plan: `PLAN.md` — Hybrid SOTA + local Qwen4 workflow (`basalt-local/qwen4-35b-a3b-abliterated`) across Etabli contracts, model routing, read-only SOTA advisory runner, and Phase 0 calibration
- Source plan SHA-256: `e6833b79874f2c367fcaaefc927c7545582b04bdb754734195a2e2763f9f04f3`
- Status: IMPLEMENTED
- Tier: high-risk; review: full
- Commit / branch: `feat/hybrid-qwen-workflow` (`70c7798f`, `c3c05239`; base `2b799ce1`)
- Workflow initiative: hybrid-qwen-workflow

## Outcome
- Registered host-local `qwen4_local` (`family: "qwen"`, `provider: "basalt-local"`, `model: "qwen4-35b-a3b-abliterated"`) in `workflow/runtime/model-routing.json` with `author_family_routes.qwen` (`["sol", "astra", "opus", "glm"]`) and `tasks.hybrid_plan_local_impl`, while keeping `pi_enabled_models` cloud-only and `qwen4_local` out of `workflow/runtime/adversary-model-policy.json` `frontier_pool`.
- Shipped strictly read-only CLI advisor `scripts/sota-advise` (with `tests/sota-advise-smoke.sh` registered in `workflow/runtime/agentic-infra-checks.tsv`): isolated empty runner `cwd` (`$WORK_DIR/run`), `--skip-git-repo-check` / `--ignore-user-config` / `--ignore-rules` / `--sandbox read-only` (Codex), `ENABLE_CLAUDEAI_MCP_SERVERS=false` / `--tools Read,Grep,Glob` / `--strict-mcp-config` / `--setting-sources ""` / `--settings '{"disableAllHooks":true}'` / `--output-format stream-json --verbose` (Claude), provenance headers (`RUNNER:`, `REQUESTED_MODEL:`, `EFFECTIVE_MODEL:`), exact single `VERDICT:` + final `STATUS: complete` validation, and hard `TERM` → `KILL` process-group watchdog.
- Updated `PLAN_TEMPLATE.md`, `PLAN_TEMPLATE_FULL.md`, `workflow/spec.md`, `workflow/skills/{plan-loop,implementation-loop,orchestration,adversary}.md`, `skills/shared/{plan-loop,implement,plan-implement}/SKILL.md`, `skills-lock.json`, and `tests/workflow-contract-coverage-smoke.sh` with the opt-in `Execution: hybrid` contract, 5 objective triggers, 4 closed verdicts, `2/slice` / `3/run` uniform `blocked` cap, `AMEND_PLAN` → `CHALLENGED` → `READY` re-approval, non-empty `author_family_routes` intersection guard, `~/.pi/scripts/sota-advise` lookup, and work-org non-disclosure.
- Recorded `docs/adr/0063-support-hybrid-sota-planning-with-local-qwen4-implementation-and-read.md` (with `Review date: 2027-01-14`, complementing ADR-0029, ADR-0052, ADR-0058, and ADR-0061 without superseding them; renumbered from ADR-0062 after rebase onto `main` #185).

## Context
- Phase 0 calibration on `basalt-local/qwen4-35b-a3b-abliterated` (`megamarchy:8097`, `n_ctx: 262144`) passed 4/4 trials: `codemode` (`only`, ADR-0061) 2/2 in 4–6 s, native Pi tools (`read,bash,edit,write`) 2/2 in 5 s, 0 comments added.
- Multi-model slice authorship (`google` planner + Slice 3 `gemini-4-neon-medium`, `openai` Slice 1 `gpt-6.2-sol` medium + Slice 4 `gpt-6.2-sol` low, `anthropic` Slice 2 `claude-opus-5-5` medium) left `zai/glm-5.4` as the sole non-author cross-family route in `author_family_routes`, which ran all T1/D1/Step-13b review and adversary passes cleanly.

## Decisions
### Dual-transport hybrid contract without a custom Pi extension
- Context: Pi retired custom subagent extensions in ADR-0058 (compiled binary incompatibility + KV-cache invalidation) and ADR-0035 requires weekly usage before adding surfaces.
- Choice: Shared `PLAN.md` contract (`Execution: hybrid`) usable both from T3 Code (`delegate_task` on `pi`) and standalone Pi CLI via `scripts/sota-advise` (resolved via `~/.pi/scripts/sota-advise`).
- Rejected options: Building `pi/extensions/sota-advisor.ts` upfront; adding `qwen4_local` to `frontier_pool` or `pi_enabled_models`; committing `basalt-local` credentials to `pi/models.json`.
- Rationale: Minimal surface with full read-only isolation, works across all hosts, and honors measure-first discipline.
- Consequences: Review date `2027-01-14` in ADR-0063 decides whether to keep, expand, or delete `scripts/sota-advise` and the hybrid contract.

### Threat-driven cwd isolation and fork-race closure in `scripts/sota-advise`
- Context: T1 Threat hunter (`zai/glm-5.4`) identified that running in caller repo cwd could expose untrusted `.codex/config.toml` or `CLAUDE.md`, and writing `group_file` from the forked child created a tiny early-cancel race.
- Choice: Run both CLIs inside an isolated empty `$WORK_DIR/run` cwd (adding `--skip-git-repo-check` for Codex), write `$pid` to `group_file` from the perl parent right after `fork`, and add a prompt rule against reproducing external secrets.
- Rejected options: Relying only on user-config flags while staying in repo cwd.
- Rationale: Closes project-config MCP/instruction loading on both runners and allows `sota-advise` to run outside Git repos.
- Consequences: Verified live (`CODEX_MCP_ISOLATION=PASS`, `CLAUDE_CWD_ISOLATION=PASS`) and pinned in `tests/sota-advise-smoke.sh` (commit `c3c05239`).

## Accepted Drift
- Original plan/spec: `scripts/sota-advise` initially ran in caller cwd without `--skip-git-repo-check`.
- Implemented reality: Commit `c3c05239` isolated runner cwd to `$WORK_DIR/run` and added `--skip-git-repo-check` following T1 Threat review.
- Why accepted: Tightens read-only isolation and prevents project-level `.codex/config.toml` / `CLAUDE.md` loading without breaking any AC.

## Validation Evidence
- Phase 0 Qwen4 calibration (4 trials, 120 s timeout each):
  - result: PASS 4/4 (`codemode` 2/2: 6s, 4s; `native` 2/2: 5s, 5s; `test_rc=0`, `comments=0`, scoped edit).
- `jq empty workflow/runtime/model-routing.json && (cd pi && bun test ./extensions/__tests__/settings-consistency.test.ts) && bash tests/pi-typecheck-smoke.sh`:
  - result: PASS (11/11 tests, 71 assertions, typecheck ok).
- `bash -n scripts/sota-advise && bash -n tests/sota-advise-smoke.sh && bash tests/sota-advise-smoke.sh && bash tests/agentic-infra-manifest-smoke.sh`:
  - result: PASS (`sota-advise smoke test: ok`, `agentic infra manifest smoke test: ok`).
- Live `scripts/sota-advise` + Threat isolation attack tests (Codex `gpt-6.2-sol` low & Claude `sonnet` low):
  - result: PASS on both runners (`CODEX_MCP_ISOLATION=PASS`, `CLAUDE_CWD_ISOLATION=PASS`, `EFFECTIVE_MODEL: unknown` on Codex / `claude-sonnet-5-5` on Claude, valid single `VERDICT:` + `STATUS: complete`).
- `bash tests/entry-chain-budget-smoke.sh && bash tests/workflow-contract-coverage-smoke.sh && bash tests/workflow-scaffold-smoke.sh && (cd pi && bun run verify:skills)`:
  - result: PASS (`151/330 lines, 12772/15000 bytes`, 17 verified skill hashes).
- `node scripts/validate-adrs && bash tests/adr-validate-smoke.sh`:
  - result: PASS (`63 record(s), next ADR-0064`).
- `scripts/verify-agentic-infra pi`:
  - result: PASS 5/5 (`pi-tests`, `pi-typecheck`, `pi-audit`, `skill-lock`, `pi-import-smoke`).
- Pre-review passes:
  - result: `simplify: clean`; `quality: pass` (`code-quality`: bash, typescript, markdown | mechanical fixed: 0 | findings: 0 | status: clean); `mutation: unavailable (linux has no sandbox-exec; isolated counterexample CONTROL_RC=0 MUTANT_RC=1 on --sandbox read-only -> workspace-write)`.
- Cross-family reviews & adversaries:
  - Plan adversary: R1–R2 `claudeAgent/claude-opus-5-5` (`CHALLENGED`, folded), R3–R4 `codex/gpt-6.2-sol` (`READY` on SHA-256 `9d1ed3f9…df3`).
  - T1 (`70c7798f`, `zai/glm-5.4`, `pi-child`, `template: inline`, `isolation: isolated`): Logic `GO` (0 findings, full tables), Spec 0 high/medium (3 low), Threat `GO WITH NOTES` (1 medium + 2 low, all fixed in `c3c05239` with live attack tests passing).
  - D1 (`70c7798f..c3c05239`, `zai/glm-5.4`): Logic `GO` (0 findings, full tables).
  - Step 13b Code-Diff Adversary (`2b799ce1..c3c05239`, `zai/glm-5.4`): `GO WITH NOTES` (0 high, 1 non-blocking medium note M1, 8 low notes, `STATUS: complete`).

## Follow-up State
- Remaining risks:
  - Pre-existing unrelated `tests/surfaces.test.mjs` failures (3 `Claude managed env` subtests failing on host `/usr/bin/claude`) keep `shell-docs`/`core` red on this host; branch remains unpushed per `AGENTS.md` § Workflow.
  - Non-blocking Adversary note M1: for plan-free `small`/`bounded-fix` runs on `qwen4-local`, specify in a follow-up where advisory logs/caps live when no `PLAN.md` exists (final report instead of `PLAN.md § Decision Log`).
  - Non-blocking Adversary notes L1–L3/L5/L7: `perl` preflight check, Claude user-memory isolation (`~/.claude/CLAUDE.md`), optional `trimEnd()` on verdict lines, expanding coverage-smoke pins, and minor wording polish.
  - `mutation: unavailable` on Linux (no macOS `sandbox-exec`).
- Parking lot: Re-evaluate custom Pi advisory extension only after ADR-0063 review date (`2027-01-14`).
- Superseded docs/specs: none (ADR-0063 complements ADR-0029, ADR-0052, ADR-0058, and ADR-0061).
- Next links: `docs/adr/0063-support-hybrid-sota-planning-with-local-qwen4-implementation-and-read.md`, `scripts/sota-advise`, `tests/sota-advise-smoke.sh`, `workflow/skills/orchestration.md`.
