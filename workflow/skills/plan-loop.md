# Plan Loop Contract

## Source resolution

Use the workspace `workflow/spec.md` and one template: `PLAN_TEMPLATE.md` by default, `PLAN_TEMPLATE_FULL.md` for broad or risky work. If scope expands, switch to the full template. For missing files resolve the same relative path in the runtime home (Pi: `~/.pi/agent/`, Claude: `~/.claude/`, Codex: `~/.codex/`), then any remaining Pi and Claude copies. Use an available template if the preferred one is missing. If no copy exists, report missing paths and build the plan with the fields below.

## Required Sequence

1. Inspect `git status --short`, the request, relevant spec/decisions, implementation and validation surface. Record precedence, freshness and conflicts. Without a spec derive criteria from the request and confirmed decisions. Classify ACs and include missing verification setup. Every Observed Fact an AC, step or check depends on cites `path:line`, or
   a command and observed output (redacted for private sources). In Notes / Handoff name any matching domain skill or `none`.
2. Start root `PLAN.md` at `Status: DRAFT` with the current `git branch --show-current`. Fill Meta, Goal, Workflow Contract (route, role, exact stop, required evidence), Acceptance Criteria, Scope, Facts And Assumptions, Requirement Trace, Steps, Checks, Risks, Decision Log, Open Questions and Notes / Handoff. State each fact, criterion and check once; refer to its ID or section elsewhere.
3. Compare each material requirement with current code and tests. Cover actors, permissions, preconditions, dependencies, bounds, valid/invalid neighbors and observable success/error/recovery as applicable.
   Record four inventories in the trace or Risks: sibling surfaces and inverse operations; deploy state (rows, clients, caches, sessions and checks); lifecycle states per stateful component; test and defeating mutation per changed behavior. Give each gap a disposition: correction, verifiable assumption, bounded experiment, blocking question or justified non-goal.
4. Name the smallest end-to-end slice and verify its environment and checks. Reconcile criteria, decisions and approach. Apply `workflow/spec.md` § Minimal READY gate; ask only narrow blocking questions. Mark the actual plan `READY` or `CHALLENGED`.

## Completion Evidence

Return status, blockers and next action. Planning writes only the active plan. A plan-only request stops here without asking whether to implement. An autonomous `plan-implement` run continues from the covering READY plan.
