---
status: accepted
date: 2026-12-11
tags: [pi, simplification, extensions, kv-cache]
affected_components: [pi/extensions/subagents.ts, pi/extensions/workflow-tools.ts, pi/extensions/lib/subagent-agents.ts, pi/extensions/lib/subagent-launcher.mjs, pi/extensions/lib/subagent-process.ts, pi/agents/Explore.md, scripts/lib/surfaces.mjs, scripts/verify-agentic-infra, workflow/skills/orchestration.md, docs/workflow-assurance.md, docs/symlink-layout.md]
---

# Retire Pi `subagents.ts`, `workflow-tools.ts`, and `pi/agents/Explore.md`

Remove the custom Pi subagent extension (`pi/extensions/subagents.ts`), its process/launcher/agent helper modules (`pi/extensions/lib/subagent-*.{ts,mjs}`), the deferred-tool wrapper (`pi/extensions/workflow-tools.ts`), the sole Pi subagent definition (`pi/agents/Explore.md`), and their dedicated tests and fixtures (`subagents.test.ts`, `workflow-tools.test.ts`, `fake-parent.ts`, `fake-pi.ts`). Prune stale managed `~/.pi/agent/agents/Explore.md` symlinks via `retireLink` in `scripts/lib/surfaces.mjs` when their raw symlink target matches `<repoDir>/pi/agents/Explore.md`, leaving personal files and foreign symlinks untouched.

Context. Two independent findings show this stack is dead code with negative value:

1. **Incompatibility with compiled Pi binaries.** `pi/extensions/lib/subagent-process.ts` checks that `basename(process.execPath)` is `node` or `bun` (optional `.exe`) and throws unconditionally on compiled standalone Pi binaries (such as the compiled Pi 1.8.0 runtime installed locally).
2. **Zero active usage and KV-cache invalidation risk.** The post-ADR-0053 Pi tool-call census (`docs/research/20261211-single-tool-harness-etabli.md`, 6 912 tool calls across 100 sessions on three active hosts from 2026-11-23 to 2026-12-11) recorded `0` calls to `subagent` / `bg_wait` / `subagent_supervisor` and `1` call to `load_workflow_tools`. Because `workflow-tools.ts` only deferred those three dead tools and mutated active tools mid-session via `pi.setActiveTools(...)` (which introduces a KV-cache prefix invalidation risk whenever invoked), keeping either extension adds startup/schema overhead with zero payoff.

Rejected options. Rewriting `subagent-process.ts` to support compiled Pi binaries was rejected because Pi sessions show zero demand for custom Pi subagents and Pi remains parent-only (`workflow/skills/orchestration.md`). Keeping `workflow-tools.ts` as an empty shell after retiring `subagents.ts` was rejected because it would serve no tools.

## Consequences

- Pi loads only the three active repo extensions (`no-comments.ts`, `pr-body.ts`, `prefer-ipv4-dns.ts`).
- `scripts/deploy-agent-workflow --apply` removes any stale `~/.pi/agent/agents/Explore.md` symlink whose raw target equals `<repoDir>/pi/agents/Explore.md` while leaving personal files and foreign symlinks untouched.
- Pi remains parent-only as stated in `workflow/skills/orchestration.md`; reintroducing Pi subagents later requires a new ADR compatible with compiled Pi runtimes.
