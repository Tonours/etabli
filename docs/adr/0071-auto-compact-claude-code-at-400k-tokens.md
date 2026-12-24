---
status: accepted
date: 2026-12-24
tags: [settings, tokens, deploy, claude]
affected_components: [claude/settings.skill-overrides.json, claude/README.md, docs/symlink-layout.md]
supersedes: ADR-0070
---

# Auto-compact Claude Code at 400k tokens

Set `autoCompactEnabled: true` and `autoCompactWindow: 400000` in `claude/settings.skill-overrides.json`. `env.CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS` stays out of the shared fragment.

Context. ADR-0070 turned auto-compaction off because the 200k window of ADR-0051 summarized long runs mid-turn. The owner asked for auto-compaction back with a 400k window: twice the room of ADR-0051, without letting a session grow to the model limit.

Trade-off. A session past the window is summarized and loses detail; one below it keeps its full context. Both keys are tracked, so a deploy overwrites local values.
