---
status: accepted
date: 2026-12-11
supersedes: [ADR-0053]
tags: [pi, codemode, thinking, settings]
affected_components: [pi/agent/settings.json, scripts/lib/pi-agent-settings-sync.mjs, tests/deploy-agent-workflow-smoke.sh, tests/surfaces.test.mjs, pi/extensions/__tests__/settings-consistency.test.ts, docs/research/20261211-single-tool-harness-etabli.md, docs/symlink-layout.md]
---

# Use Pi `codemode.mode: "only"` and `defaultThinkingLevel: "low"` by default

Keep native `builtin:mcp` and `builtin:codemode` (`defaultTools: ["+codemode"]`) from ADR-0053, set `"codemode": { "mode": "only" }` and `"defaultThinkingLevel": "low"` in `pi/agent/settings.json`, and extend `scripts/lib/pi-agent-settings-sync.mjs` to validate and converge both keys across deployed hosts.

Context. Two empirical findings from `docs/research/20261211-single-tool-harness-etabli.md` reversed ADR-0053's initial `"on"` + `"medium"` defaults:

1. **Passive `"on"` mode leaves `codemode` almost unused.** Post-ADR-0053 telemetry across three active hosts (6 912 tool calls) showed `zai/glm-5.4` invoking `codemode` in only `1.57 %` of calls (`78 / 4 984`), while the frontier control `openai-codex/gpt-6.2-sol` in `"only"` mode cut turns (`-37.5 %`), tool calls (`-42.9 %`), wall time (`-21.7 %`), and API cost (`-28.3 %`) on `T2` while keeping `no-comments.ts` active on `tools.edit` inside `codemode`.
2. **`defaultThinkingLevel: "medium"` mapped to `"high"` on `zai/glm-5.4`.** `pi/models.json` maps `thinkingLevelMap.medium -> "high"` for `zai/glm-5.4`, which produced 35k–42k output + reasoning tokens on the 11 timed-out trials at 600 s in the initial benchmark. A 6-trial `zai/glm-5.4 --thinking low` benchmark on `T2` (`bwrap --clearenv`, 300 s cap, `n=2` per arm) completed `6/6` and passed `6/6`, with `codemode: "only"` beating both `"on"` and `no_codemode` on turns (`9.0` vs `11.5` / `11.0`), tool calls (`8.0` vs `12.0` / `13.0`), wall time (`130.9 s` vs `133.2 s` / `173.8 s`), and API cost (`$0.0964` vs `$0.1049` / `$0.1169`).

Sync contract. `scripts/lib/pi-agent-settings-sync.mjs` validates tracked `codemode.mode` (`"on" | "only"`) and `defaultThinkingLevel` (`"off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max"`), fails closed before any backup or write on invalid tracked shapes or malformed local `codemode` (non-plain-object or non-string `mode`) / non-string `defaultThinkingLevel`, and converges mismatched string values (including absent keys or unknown string values) to the tracked values across `deploy`, `check`, `--dry-run`, and `managed` bootstrap/symlink-migration modes. Unrelated keys inside local `codemode` (such as `inlineBudget`), personal `defaultProvider`/`defaultModel`, and explicit per-model `modelThinkingLevels` overrides remain preserved. Opt-out detection matches Pi 1.8's `defaultTools` resolution (plain names form the initial selection, then `+name`/`-name` modifiers apply in order, and `[]` is an explicit empty built-in tool selection). When resolved `defaultTools` leaves `codemode` inactive (e.g., `["-codemode"]`, `["+codemode", "-codemode"]`, `["read", "-codemode", "codemode"]`, or `[]`), `pi-agent-settings-sync.mjs` preserves that opt-out, skips forcing `codemode.mode: "only"`, and clears a previously synced `codemode.mode: "only"` back to Pi's default `"on"` (deleting `codemode` when empty while keeping unrelated keys like `inlineBudget`) so an MCP server auto-enabling `codemode` does not hide direct tools. Hosts wanting to prevent MCP servers from auto-enabling `codemode` at all can also set `autoEnableCodemode: false` in `mcp.json`. This changes the previous `defaultThinkingLevel` priority on existing profiles: tracked `"low"` now converges host profiles (`"high"`, `"xhigh"`, `"medium"`, or absent) rather than leaving stale local values in place.

Rejected options. Switching Pi to `bash,read` only was rejected because sandbox probes confirmed `no-comments.ts` is bypassed by Bash file writes whereas `codemode`'s `tools.edit` still invokes `tool_call` guards. Leaving `defaultThinkingLevel` unmanaged per host was rejected because `medium -> high` on `zai/glm-5.4` was the exact failure mode causing 600 s timeouts.

## Consequences

- Deployed Pi hosts converge to `codemode.mode = "only"` and `defaultThinkingLevel = "low"`, keeping `no-comments.ts` and `pr-body.ts` guards active on nested `codemode` tool calls.
- Any host needing direct tools can opt out locally via `defaultTools: ["-codemode"]` (and re-run `deploy-agent-workflow --apply` if previously synced) without fighting `deploy-agent-workflow --check`: `pi-agent-settings-sync.mjs` skips imposing `codemode.mode = "only"` and clears any previously synced `codemode.mode: "only"` back to Pi's default `"on"` (while `defaultTools: []` remains an explicit empty built-in tool selection; hosts with MCP servers can additionally set `autoEnableCodemode: false` in `mcp.json`).
- ADR-0053 is superseded by this decision; all native `builtin:mcp` and `npm:pi-mcp-adapter` retirement rules from ADR-0053 remain intact.
- Review date: 2027-01-11. Re-audit Pi transcripts after 30 days on `codemode.mode = "only"` + `defaultThinkingLevel = "low"` for completion rate, errors, or friction.
