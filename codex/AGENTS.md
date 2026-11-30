# Etabli for Codex

At session start read `~/.codex/workflow/agent-rules.md` once. Use the repository instructions and `workflow/spec.md` to route. Missing workflow files resolve under `~/.codex/workflow/`, plan templates under `~/.codex/`.

- Ask questions through `request_user_input`. Enforce PR-body, comment and read-only reviewer rules directly. Codex has no Etabli hooks. The host's sandbox and approval policy gate effects. Report a refusal.
- For `/goal` follow `workflow/skills/orchestration.md` (measurable condition and cap).
- For recurring automations read their `memory.md` first, process the delta and update it before handoff.
- For local Codex audits read scoped state, history and logs only. Aggregate first. Never open auth files, keys or tokens.
