# Implemented: extract durable adapter to private repo and publish Pi single-tool benchmark

## Metadata
- Archived: 2026-12-11
- Source plan: `PLAN.md` — Park durable/ in a private repo and run a reproducible Pi single-tool / Code Mode benchmark
- Source plan SHA-256: `4b58afcb9b41e0b52b1b4658829f44a585e61f7cb709023067bf1dc35a80a28d`
- Status: IMPLEMENTED
- Tier: high-risk; review: full
- Commit / branch: `9f2a0f2d` (`refactor/extract-durable`, PR #169), `docs/single-tool-benchmark` (PR 2 stacked on PR #169)
- Workflow initiative: none

## Outcome
- **Slice 1 (PR #169, `refactor/extract-durable` @ `9f2a0f2d`):**
  - Created private `Tonours/etabli-durable` (`isPrivate: true`), exported `main`-ancestry history (`33320bb6`, 23 `--no-merges` commits) of `durable/`, `scripts/etabli-durable`, and `scripts/etabli-durable-monitor` via `uvx git-filter-repo`, stripped historical `durable/web/{app.js,style.css}`, added the 14-file standalone snapshot + `.gitignore` + `README.md`, and published `main` @ `60f72b414225da4cdb99266187f22b5eab00f560`. Fresh clone passed 358/358 tests under Node v26.14.0 + SQLite 3.54.1; full-history `gitleaks` (24 commits) and object audit passed with 0 findings.
  - Backed up `gromarchy` durable state, monitor state, `durable.json`, and `tailscale serve status --json` into `~/.local/state/etabli-durable-backup-20261211/` (`0700`/`0600`), verified offline SQLite integrity (`ok`, both Nov 15 runs present) + JSON + worktree parity, removed Tailscale `:443` while keeping `:8443` (`pi-workbench-pilot`) verbatim identical, and stopped/disabled/unlinked all 5 `etabli-durable*` systemd units.
  - Removed `durable/**` (144 files), `scripts/etabli-durable*`, `.gitignore` build rules, `verify-durable` CI job, `durable` manifest/runner entries, `"durable"` routing block, and active durable clauses across `AGENTS.md`, `README.md`, `workflow/`, and `docs/symlink-layout.md`; accepted `ADR-0057` superseding `ADR-0046` and `ADR-0047` and noting `ADR-0052`'s durable exception moves with the adapter; added `"google"` to `workflow/runtime/model-routing.json` `author_family_routes`.
- **Slice 2 (`docs/single-tool-benchmark`, stacked on `refactor/extract-durable`):**
  - Ran a sanitized 5-host baseline census (`megamarchy`, `gromarchy`, `macbook-work`, `omarchy`, `macmini` directly verified with absent dirs): per-call post-ADR-0053 Pi telemetry (`100` sessions, `6 912` calls) shows `bash` 78.0%, `codemode` 1.26% (`zai/glm-5.4`: 1.57%, `zai/glm-5.3`: 0.0%), `load_workflow_tools`: 1 call, `subagent*`: 0 calls; Claude 7d audit + strict `isLoneRead` baseline recorded across 3 active hosts (`6.6%–10.0%` all turns; `macbook-work` first-turn context p50 `79.1 K`).
  - Executed a 24-trial controlled Pi A/B/C benchmark (`minimal-direct` vs `codemode: "only"` vs `bash,read`) inside `bwrap --clearenv` (sentinel env check passed in both trial and grading sandboxes; wire-level serialized tools proven for `zai/glm-5.4` via `payload.tools` and `openai-codex/gpt-6.2-sol` via WebSocket `response.create` `input[0]` `additional_tools`; `no-comments.ts` synthetic probe proven active in Arms A/B and bypassed in Arm C). Published `docs/research/20261211-single-tool-harness-etabli.md` and linked it from `README.md`.

## Decisions
### Park `durable/` now instead of waiting for 2027-01-18
- Choice: accelerate ADR-0046's deletion review and extract `durable/` into private `Tonours/etabli-durable`.
- Rejected options: leave 144 unused files and one CI job in `etabli` until 2027-01-18; delete without history export or `gromarchy` backup.
- Consequences: `etabli` drops ~13k unused lines immediately; `gromarchy` host state stays preserved outside Git for clean reactivation if needed.

### Keep Pi runtime and Claude hooks unchanged in this plan
- Choice: publish empirical evidence and go/no-go criteria only; defer Pi `codemode` / `workflow-tools` / `subagents` and Claude `batch-reads-nudge` / `permissions.deny` changes to their date-gated single-behavior follow-up plans.
- Rejected options: switch Pi globally to `codemode: "only"` or `bash,read` before `zai/glm-5.4` completes a controlled benchmark and before ADR-0053's 2026-12-23 review.
- Consequences: `no-comments` guard stays intact; `gpt-6.2-sol` evidence (-37.5% turns, -28.3% cost on T2 in `codemode: "only"`) informs a targeted future plan.

## Accepted Drift
- Owner Option 1 on Slice 1: added `"google": ["sol", "astra", "opus", "glm"]` to `workflow/runtime/model-routing.json` `author_family_routes`, quarantined 3 stale local `~/.agents/skills/alambic-obvault/SKILL.md.bak.*` files on `megamarchy` to clear `guards-active`, and deferred the pre-existing upstream `pi-audit` (`protobufjs@7.6.5` in `pi/package.json`) bump out of PR #169.
- Slice 2 branch stacking & protocol transparency: stacked `docs/single-tool-benchmark` directly on `refactor/extract-durable` (`9f2a0f2d`) while PR #169 awaits merge; documented `git archive` base-tree `docs/plan/` archives (none of the target task plans existed at `<baseSha>`), access-token-only Codex copies (`refresh: "disabled-in-benchmark"`), `PI_OFFLINE=1` + `BENCH_PROBE_LOG`, and 6-worker concurrency explicitly in the research note.

## Validation Evidence
- Slice 1: `Tonours/etabli-durable` @ `60f72b414225` (`isPrivate: true`, `gitleaks` 0 leaks, 358/358 tests); `gromarchy` offline restore (`RESTORE_INTEGRITY=ok`) + detach (`TAILSCALE_CHECK=OK`, `GROMARCHY_DETACH=OK`); `verify-agentic-infra core` 17/17 PASS, `bun test pi/extensions/__tests__/` 138/138 PASS, `validate-adrs` 57/57 PASS, `verify-agentic-infra durable` exit 2, `.githooks/scan-secrets` exit 0, PR #169 CI `verify-shell-and-docs` green (`verify-pi-typescript` fails only on deferred `protobufjs@7.6.5` advisory); mutation probe unavailable on Linux (`no sandbox-exec`).
- Slice 2: `BENCH_HOST_SENTINEL` absent in both `bwrap --clearenv` sandboxes (`TRIAL_SENTINEL_ABSENT=OK`, `GRADE_SENTINEL_ABSENT=OK`); base-to-HEAD comment checker defeating mutation killed (`clean: false`); 10/10 relative links verified; candidate commit SHA passes `verify-agentic-infra shell-docs` and `.githooks/scan-secrets`.

## Review
- Plan adversary: `codex` / `gpt-6.2-sol` (`high`, OpenAI family) Passes 1–8 → **`READY`** (`bc876cc7`); explicit `$adversary` Pass 9 `claudeAgent` / `claude-opus-5-5` (`high`, Anthropic family) → **`READY`** (`c86954ac`).
- Slice 1 review: Logic Hunter (`claude-sonnet-5-5`, Anthropic) `GO WITH NOTES`; Spec Hunter (`claude-sonnet-5-5`, Anthropic) `GO WITH NOTES`; Code-Diff Adversary (`gpt-6.2-sol`, OpenAI) 0 code defects (2 process gates resolved via Owner Option 1).
- Slice 2 cross-family review (`codex` / `gpt-6.2-sol`, `high`, OpenAI): Pass 1 `BLOCK` → Pass 2 `BLOCK` → Pass 3 **`GO WITH NOTES`** (0 blocker/high/medium; wire-level Codex WebSocket `response.create` `additional_tools` capture verified).
- Follow-up host sync after PR #169 merge: run `scripts/deploy-hosts gromarchy` (+ remove untracked `~/work/etabli/durable/{node_modules,web/app.js,web/style.css,.web-build-*}` on `gromarchy`) and on `megamarchy` fast-forward `~/work/etabli` + run `~/work/etabli/scripts/deploy-agent-workflow --apply` then `--check`.
