---
status: superseded by ADR-0071
date: 2026-12-23
tags: [settings, tokens, deploy, claude]
affected_components: [claude/settings.skill-overrides.json, scripts/lib/claude-settings-sync.mjs, claude/README.md, docs/symlink-layout.md]
superseded_by: ADR-0071
---

# Disable Claude Code auto-compaction across the shared fragment

Set `autoCompactEnabled: false` in `claude/settings.skill-overrides.json`, admit `autoCompactEnabled` in `SCALAR_KEYS` of `scripts/lib/claude-settings-sync.mjs`, and drop `autoCompactWindow: 200000` and `env.CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS: "100000"` from the shared fragment (retaining the remaining ADR-0051 token-usage settings and writer validation).

Context. The 200k compaction threshold introduced in ADR-0051 forced Opus 5.6 (1M window) and long multi-step investigation or audit runs to auto-compact mid-turn, losing exact code citations, kernel timings, and intermediate state. Because `claude-settings-sync.mjs` preserves local keys struck from the shared fragment, existing host `autoCompactWindow`, `env.CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS`, and `env.CLAUDE_CODE_AUTO_COMPACT_WINDOW` entries are cleaned up via an idempotent host migration across `megamarchy`, `gromarchy`, `omarchy` (`macmarchy` and `minimarchy`), and `macbook-work` (`~/.claude` and `~/.claude-perso`).

Trade-off. Long sessions retain their full lossless context up to the model limit instead of summarizing automatically; manual `/compact` remains available at explicit task boundaries, while unattended sessions that reach the full context ceiling will stop rather than summarize silently.
