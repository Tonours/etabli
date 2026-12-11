---
status: accepted
date: 2026-12-11
supersedes: [ADR-0046, ADR-0047]
tags: [durable, simplification, architecture]
affected_components: [durable, scripts/etabli-durable, scripts/etabli-durable-monitor, .github/workflows/agentic-infra.yml, workflow/runtime/agentic-infra-checks.tsv, scripts/verify-agentic-infra, workflow/runtime/model-routing.json, workflow/spec.md, workflow/plan-archive.md, workflow/skills/plan-loop.md, docs/symlink-layout.md, AGENTS.md, README.md]
---

# Extract the durable adapter to a private repository

The `durable/` personal daemon adapter (144 files, 12 873 lines), its launcher scripts (`scripts/etabli-durable`, `scripts/etabli-durable-monitor`), its dedicated `verify-durable` CI job and manifest checks, its `model-routing.json` block, its `.gitignore` web-build rules, and its workflow/documentation exceptions are removed from `etabli` and parked in the private repository `Tonours/etabli-durable` (published SHA `60f72b414225da4cdb99266187f22b5eab00f560`).

Context. The 2026-12-09 amendment to ADR-0046 set a 2027-01-18 deletion review because `durable/` had zero real runs. On 2026-12-11, `etabli-durable ls` on `gromarchy` still listed only the two 2026-11-15 qualification runs (`done`, zero real or active runs), and the owner chose to park the adapter in a temporary private repository immediately instead of maintaining ~13k lines and a third CI job in `etabli`.

Extraction and host teardown. `Tonours/etabli-durable` preserves the 23-commit `main`-ancestry source history of `durable/` and `scripts/etabli-durable*` from `33320bb6642fb98d4bb4e540fde9b6c42696f5fc` (excluding historical generated `durable/web/{app.js,style.css}` bundles) plus a pinned snapshot of the 14 referenced files (13 `workflow/` files and `PLAN_TEMPLATE_FULL.md`) that `durable/` imports or reads at runtime, verified standalone (`bun run typecheck && bun run test`, 358/358 passing) and scanned with `gitleaks`. On `gromarchy`, `~/.local/state/etabli-durable/`, `~/.local/state/etabli-durable-monitor/`, `~/.config/etabli/durable.json`, and `tailscale serve status --json` were backed up locally preserving private modes (`0700` directories, `0600`/`0400`/`0700` private archive and executable files) and verified by an offline SQLite restore check; Tailscale port `443` was removed while leaving port `8443` unchanged, and all five `etabli-durable*` systemd user units were stopped, disabled, and unlinked.

ADR-0052 amendment. The `Durable exception` noted in `docs/adr/0052-standard-tier-runs-one-cross-family-review.md` follows the extracted adapter into `Tonours/etabli-durable` along with the removed `workflow/spec.md` § Durable runs section. ADR-0052's standard-tier cross-family review rule and its 2026-12-21 review remain active in `etabli`.

## Consequences

- `etabli` returns to a single shared harness tree over Claude Code, Codex, and Pi, with two CI jobs (`verify-shell-and-docs` and `verify-pi-typescript`).
- ADR-0046 and ADR-0047 are superseded by this decision.
- Reactivating the daemon later runs from `Tonours/etabli-durable` without coupling back to `etabli`, or requires a new ADR to re-admit it.
