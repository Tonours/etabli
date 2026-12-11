# Implemented: harness simplification wave (protobufjs, Pi subagents/codemode, Claude deny-list/batch-reads-nudge)

## Metadata
- Archived: 2026-12-11
- Source plan: `PLAN.md` — Harness simplification wave: protobufjs audit fix, retire dead Pi subagents & workflow-tools, retire Claude permissions.deny & batch-reads-nudge, and enable Pi codemode.mode="only" + defaultThinkingLevel="low"
- Source plan SHA-256: `471136b9e827e7acd94de2dd9aeb0bce8cdadeb8402364cf09a1736751a04460`
- Status: IMPLEMENTED
- Tier: high-risk; review: full
- Commit / branch: `87b75d57` (`fix/pi-protobufjs-audit`, PR #172), `306e0dad` (`refactor/retire-pi-subagents-workflow-tools`, PR #173), `08f6f7d7` (`refactor/retire-claude-deny-list`, PR #174), `1272c33a` (`refactor/retire-batch-reads-nudge`, PR #175), `853517fd` (`feat/pi-codemode-only-and-low-thinking`, PR #176)
- Workflow initiative: none

## Outcome
- **Slice 1 (PR #172, `fix/pi-protobufjs-audit` @ `87b75d57`):**
  - Bumped `protobufjs` override from `7.6.5` to `7.6.6` in `pi/package.json` and refreshed `pi/bun.lock`, resolving `GHSA-vr58-973w-rrxh` and `GHSA-85hq-9rm8-3w8q` (`pi-audit` 0 vulns).
- **Slice 2 (PR #173, `refactor/retire-pi-subagents-workflow-tools` @ `306e0dad`):**
  - Deleted dead Pi extensions `pi/extensions/subagents.ts`, `pi/extensions/workflow-tools.ts`, `pi/extensions/lib/subagent-{agents.ts,launcher.mjs,process.ts}`, `pi/agents/Explore.md`, and their tests/fixtures (`subagents.test.ts`, `workflow-tools.test.ts`, `fake-parent.ts`, `fake-pi.ts`).
  - Added `retireLink` for `~/.pi/agent/agents/Explore.md` in `scripts/lib/surfaces.mjs` (hardened with `readLinkOrNull` + pre-unlink re-check), updated `scripts/verify-agentic-infra`, `installed-extension-loader.test.ts`, `tests/deploy-agent-workflow-smoke.sh` (managed symlink `--check`/`--apply`, personal regular-file preservation, and foreign symlink preservation), `workflow/skills/orchestration.md`, `docs/workflow-assurance.md`, `docs/symlink-layout.md`, and accepted **ADR-0058**.
- **Slice 3 (PR #174, `refactor/retire-claude-deny-list` @ `08f6f7d7`):**
  - Removed `"permissions"` (`"deny"`) from `claude/settings.skill-overrides.json`, removed `"deny"` from `PERMISSION_KEYS` and dropped `DENY_ENTRIES` / deny merge logic in `scripts/lib/claude-settings-sync.mjs` (keeping `permissions.defaultMode` supported, refusing tracked `permissions.deny` before backup/write, and preserving local `permissions.deny` verbatim).
  - Updated `tests/surfaces.test.mjs`, `claude/README.md`, `docs/symlink-layout.md`, marked ADR-0054 superseded by **ADR-0059**, and accepted **ADR-0059** (isolated review launchers in `claude/scopes/work/scripts/pr-council-review/lib.sh` kept separate and untouched).
- **Slice 4 (PR #175, `refactor/retire-batch-reads-nudge` @ `1272c33a`):**
  - Deleted `claude/hooks/batch-reads-nudge.mjs`, `workflow/runtime/batch-reads-nudge.mjs`, and `tests/batch-reads-nudge.test.mjs`; dropped `batch-reads-nudge-test` from `workflow/runtime/agentic-infra-checks.tsv`; removed the `*` group from `claude/settings.workflow-hooks.json`; added `batch-reads-nudge.mjs` to `RETIRED_HOOK_COMMANDS` in `scripts/lib/claude-hooks-fragment.mjs`.
  - Updated `tests/guards-active-smoke.sh` (adding explicit retirement check/merge test), `claude/README.md`, marked ADR-0055 superseded by **ADR-0060**, and accepted **ADR-0060**.
- **Slice 5 (PR #176, `feat/pi-codemode-only-and-low-thinking` @ `853517fd`):**
  - Set `"codemode": { "mode": "only" }` and `"defaultThinkingLevel": "low"` in `pi/agent/settings.json`; extended `scripts/lib/pi-agent-settings-sync.mjs` to validate and converge both keys fail-closed across `deploy`, `check`, `--dry-run`, and `managed` modes while preserving unrelated `codemode` keys (`inlineBudget`), personal `defaultProvider`/`defaultModel` and `modelThinkingLevels`, and matching Pi 1.8 two-phase `defaultTools` opt-out semantics (skipping and clearing `"only"` when resolved `defaultTools` leaves `codemode` inactive).
  - Updated `tests/deploy-agent-workflow-smoke.sh`, `tests/surfaces.test.mjs`, `pi/extensions/__tests__/settings-consistency.test.ts`, `docs/research/20261211-single-tool-harness-etabli.md` (6-trial `zai/glm-5.4 --thinking low` benchmark table + `macbook-work` descriptive ADR-0055 audit + updated §6), `docs/symlink-layout.md`, marked ADR-0053 superseded by **ADR-0061**, and accepted **ADR-0061**.
- **Slice 6 (4-host rollout @ `853517fd`):**
  - Deployed and verified across all 4 hosts (`megamarchy`, `gromarchy`, `omarchy`, `macbook-work`) and all 5 regular-file Claude roots (`~/.claude` × 4 + `macbook-work` `~/.claude-perso`, preserving `~/.claude-second/settings.json` symlink): managed `Explore.md` removed, `batch-reads-nudge.mjs` stripped via `claude-hooks-merge` and symlink pruned, 5 retired ADR-0054 `permissions.deny` entries removed via fixture-tested `migrate-adr0054-deny.mjs` (exclusive `0600` backups + byte-identical idempotent reruns), Pi converged to `codemode.mode = "only"` and `defaultThinkingLevel = "low"`, `deploy-agent-workflow --check` = `0 issue(s)` on all hosts/roots, `claude-hooks-check` ok on all 5 roots, and live unisolated `guards-active-smoke.sh` passed on `megamarchy`.

## Decisions
### Delete the entire tracked Claude `permissions.deny` list (ADR-0059)
- Choice: follow ADR-0054's strict review rule after the owner restored `Artifact` on 2026-12-09 and clean the 5 retired entries on live hosts via a one-shot idempotent migration script.
- Rejected options: keep the remaining 5 entries in the fragment; have `claude-settings-sync.mjs` auto-delete local `permissions.deny` entries.
- Consequences: `claude-settings-sync.mjs` refuses tracked `permissions.deny` and never mutates local `permissions.deny`.

### Accelerate Pi `codemode.mode: "only"` + `defaultThinkingLevel: "low"` and retire `batch-reads-nudge.mjs` (ADR-0060, ADR-0061)
- Choice: execute based on fresh empirical measurements (`pi/models.json` `medium -> high` root cause; 6-trial `zai/glm-5.4 --thinking low` benchmark 6/6 pass with `"only"` beating `"on"` and `no_codemode`; descriptive `macbook-work` audit showing strict `isLoneRead` at 6.7%–7.4% and 29 148 calls/week conditional hook-spawn ceiling).
- Rejected options: wait for the original 2026-12-18 / 2026-12-23 review dates; switch Pi to `bash,read` only (bypasses `no-comments.ts`).
- Consequences: Pi uses `codemode: "only"` + `low` thinking with `no-comments.ts`/`pr-body.ts` intact and clean Pi 1.8 opt-out support; Claude drops `*` per-tool hook overhead.

## Accepted Drift
- During `macbook-work` rollout on `~/.claude-perso`, governed pre-existing ungoverned local skill `geder` (`user-invocable-only`) via `CLAUDE_CONFIG_DIR="$HOME/.claude-perso" ~/work/etabli/scripts/claude-skill-load-check --fix` so `--check` settled at `0 issue(s)`.
- Accepted residual Medium review notes documented per slice: irreducible POSIX `unlink(2)` TOCTOU in single-user `surfaces.mjs` `retireLink` (Slice 2); duplicate-token `defaultTools` edge case `["read", "codemode", "codemode", "-codemode"]` in `pi-agent-settings-sync.mjs` (Slice 5).

## Validation Evidence
- Slice 1 (`65185312`): `verify-agentic-infra pi` 4/4 PASS (`pi-audit` 0 vulns), `core` 17/17 PASS, `.githooks/scan-secrets` 0 leaks.
- Slice 2 (`1845ed28`): `verify-agentic-infra full` 49/49 PASS, `validate-adrs` 58 PASS, `.githooks/scan-secrets` 0 leaks.
- Slice 3 (`45ad8899`): `verify-agentic-infra full` 49/49 PASS, `validate-adrs` 59 PASS, `.githooks/scan-secrets` 0 leaks.
- Slice 4 (`33d540af`): `LIVE_HOME="$ISOLATED_CLAUDE_HOME" verify-agentic-infra full` 48/48 PASS, real-`$HOME` `pi-skill-load-check` & `pi-dmi-stamp --check` PASS, `validate-adrs` 60 PASS, `.githooks/scan-secrets` 0 leaks.
- Slice 5 (`6e1c326d`): `LIVE_HOME="$ISOLATED_CLAUDE_HOME" verify-agentic-infra full` 48/48 PASS, real-`$HOME` `pi-skill-load-check` & `pi-dmi-stamp --check` PASS, `validate-adrs` 61 PASS, `.githooks/scan-secrets` 0 leaks.
- Slice 6 (`853517fd`): synthetic migration fixture tests PASS; 4-host rollout & `--check` (`0 issue(s)` on `megamarchy`, `gromarchy`, `omarchy`, `macbook-work` primary + `~/.claude-perso`); 5/5 `claude-hooks-check` ok; 5/5 byte-identical migration reruns (`78e18255`, `908d3aa6`, `f2d3cdac`, `7701505c`, `47ea4334`); live unisolated `guards-active-smoke.sh` PASS on `megamarchy`.

## Review
- Plan adversary: `codex` / `gpt-6.2-sol` (`high`, OpenAI family) Passes 1–4 → **`READY`** (`2bb92a3d`, 0 blocker, 0 high).
- Slice 1 (Standard): `codex` / `gpt-6.2-sol` (OpenAI) → `GO WITH NOTES` (No findings).
- Slice 2 (High-risk): Logic Hunter & Spec Hunter (`claude-sonnet-5-5`, Anthropic) `GO WITH NOTES`; Code-Diff Adversary (`gpt-6.2-sol`, OpenAI) Pass 1 → Re-check (0 blocker, 0 high; residual POSIX `unlink` TOCTOU accepted).
- Slice 3 (High-risk): Logic Hunter, Spec Hunter & Isolated Threat Hunter (`claude-sonnet-5-5`, Anthropic) `GO WITH NOTES`; Code-Diff Adversary (`gpt-6.2-sol`, OpenAI) `GO WITH NOTES` (0 blocker, 0 high).
- Slice 4 (High-risk): Logic Hunter & Spec Hunter (`claude-sonnet-5-5`, Anthropic) `GO WITH NOTES`; Code-Diff Adversary (`gpt-6.2-sol`, OpenAI) `GO WITH NOTES` (0 blocker, 0 high).
- Slice 5 (High-risk): Logic Hunter & Spec Hunter (`claude-sonnet-5-5`, Anthropic) `GO WITH NOTES`; Code-Diff Adversary (`gpt-6.2-sol`, OpenAI) Passes 1–4 → **`GO WITH NOTES`** (0 blocker, 0 high; Pi 1.8 MCP opt-out and two-phase `defaultTools` resolution resolved).
