# Linear Ticket Create Contract

Create or draft one behavior per issue and PR. Use Linear MCP. Another integration requires an explicit user override. Without Linear MCP stop with `LINEAR_MCP_UNAVAILABLE`, except for an explicit draft-only request. Setup: `docs/mcp-strategy.md` § Linear MCP gap.

1. Resolve the level. An initiative spanning Epics needs a Linear project created by the owner first. An Epic sits directly under a Project. Apply its org convention (employer Product: `Epic` label, `Backlog` status). For issues under a named Epic resolve its `parentId`.
2. For the target org consult available `linear-conventions-*` memory for team, project, label, title and hierarchy. Check relevant code or docs the user named.
3. Prepare the title, native fields and level-specific body from `workflow/linear-ticket-template.md`. Load `workflow/ticket-template.md` only when the generic development-ticket format is requested. If the Linear template is missing, warn and use Outcome, Context, Scope, Non-goals, behavioral Acceptance criteria, Validation and Stop conditions for an issue, or Context, Goal, Acceptance criteria and spec link for an Epic. Include reproduction, expected/actual results and a regression check for bugs.
4. Split multiple behaviors. Resolve partial fields through MCP, asking only when team/project ambiguity blocks creation. Do not guess assignee, estimate, cycle or priority. Choose and disclose Epic priority. Keep uncertain product facts in assumptions.
5. Draft-only: return `Status: DRAFT`, reason, title and body. Blocked: return `Status: BLOCKED`, reason and available draft. Otherwise create via MCP once the target is resolved and return the issue key, title, URL, assumptions and next action.
