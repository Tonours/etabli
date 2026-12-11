---
status: accepted
date: 2026-12-11
supersedes: [ADR-0054]
tags: [settings, tokens, deploy, simplification]
affected_components: [claude/settings.skill-overrides.json, scripts/lib/claude-settings-sync.mjs, claude/README.md, docs/symlink-layout.md]
---

# Retire tracked Claude `permissions.deny` from the shared fragment

Remove `"permissions"` (`"deny"`) from `claude/settings.skill-overrides.json` and remove `"deny"` / `DENY_ENTRIES` from `scripts/lib/claude-settings-sync.mjs`. The sync writer continues to support `permissions.defaultMode`, rejects `permissions.deny` (and `allow`, `ask`, `additionalDirectories`) in tracked fragments before any backup or write, and leaves any local `permissions.deny` entries untouched during sync. Isolated review launchers (`claude/scopes/work/scripts/pr-council-review/lib.sh`) use their own `--disallowedTools` list and stay unchanged.

Context. ADR-0054 set an explicit 2026-12-08 review rule: "The whole list is deleted if an entry had to be struck to get work done, or if the 7-day audit shows a `cli` first-turn drop under 12k tokens." On 2026-12-09 the owner struck `Artifact` from the tracked fragment to use the tool, and on 2026-12-11 the owner approved applying the strict ADR-0054 deletion rule rather than keeping the remaining five entries (`SendFeedback`, `ShareOnboardingGuide`, `Agent(Explore)`, `Agent(Plan)`, `Agent(statusline-setup)`).

Host cleanup. Because `claude-settings-sync.mjs` never deletes local keys struck from the tracked fragment (preserving user-owned settings), removing the five retired entries from live `~/.claude/settings.json` files (five regular-file roots across `megamarchy`, `gromarchy`, `omarchy`, and `macbook-work` `~/.claude` + `~/.claude-perso`, leaving `macbook-work`'s `~/.claude-second/settings.json` symlink untouched) is performed by a separate one-shot idempotent host migration script during rollout.

Rejected options. Keeping the five non-`Artifact` entries in the fragment was rejected by the owner under ADR-0054's explicit review rule. Having `claude-settings-sync.mjs` delete retired entries from local `permissions.deny` automatically was rejected to preserve the rule that the sync writer never mutates or removes user-owned local deny entries.

## Consequences

- `claude/settings.skill-overrides.json` no longer manages `permissions.deny`, and `scripts/lib/claude-settings-sync.mjs` refuses any tracked `permissions.deny` key before backup or write.
- Local user-owned `permissions.deny` entries are preserved verbatim across sync writes.
- ADR-0054 is superseded by this decision.
