---
name: linear-ticket-create
description: Drafts, creates or splits Linear tickets. Use for new issues, not project setup or implementation.
argument-hint: [ticket context]
allowed-tools: [Read, Glob, Grep, Bash, AskUserQuestion]
---

# Linear Ticket Create

Read and follow the shared contract in
`workflow/skills/linear-ticket-create.md`.

Resolve the same path in the workspace, then the active harness home (Codex: `~/.codex/`), then remaining `~/.pi/agent/` and `~/.claude/` copies. If absent, stop with `SHARED_CONTRACT_MISSING`.

Rules:
- Use Linear MCP as the Linear integration.
- If no Linear MCP tool is available, stop with `LINEAR_MCP_UNAVAILABLE`
  unless the user explicitly asked for a draft only.
- One ticket equals one behavior equals one PR.
