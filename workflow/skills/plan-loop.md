# Plan Loop Contract

Adapters add syntax; source resolution, READY and no-implement rules stay shared.

Shape root `PLAN.md`. Stop at `READY` or `CHALLENGED`.

## Source resolution

Read `workflow/spec.md`. After inspecting the task, open only `PLAN_TEMPLATE.md`
for an ordinary plan or `PLAN_TEMPLATE_FULL.md` for broad, risky or explicitly
full plans. If scope grows, open the full template and carry the decisions forward.
Resolve each file in the workspace, then `~/.pi/agent/`, then `~/.claude/`.
Codex also has its linked copies under `~/.codex/`. If the selected template
is missing everywhere, create root `PLAN.md` using the sequence below. Report
any missing source and apply the READY gate using the available contract.

## Required Sequence

1. Inspect `git status --short` and relevant request/spec, tickets, decisions,
   code, launch/tests and recipe. Record precedence, freshness and conflicts;
   derive provisional criteria from the request/confirmed decisions if no spec
   exists. Classify ACs; include missing verification setup in scope.
   Every Observed Fact an AC, step or check depends on cites `path:line`, or
   a command with its observed output; a private source cites the command
   and a redacted result.
   Load domain skills only on a clear
   match; name them or `none` in `Notes / Handoff`.
2. Create or refresh root `PLAN.md` from the selected template. Set `Branch`
   to the current `git branch --show-current`.
3. State the goal, bounded scope, known risks (or none), and name risky files.
4. Start with a bare `- Status: DRAFT` line.
5. Fill `Workflow Contract` (every plan):
   - `Route`: the workflow route from `workflow/spec.md`.
   - `Role`: planner, challenger, reviewer, verifier, implementer, reporter,
     or a bounded combination.
   - `Stop condition`: exact condition that ends the current workflow.
   - `Required evidence`: command, artifact, source, or manual check needed
     before completion.
6. Pair each material behavior with its proof: entry point, action, expected
   result and a failure the check must catch. For a persisted lookup keyed by
   a changeable name, test the decision after another entity takes that name.
   For each material spec/code gap, cite the source and observed state. Choose
   a correction, verifiable assumption, experiment, blocking question or
   justified non-goal. For an ordinary plan, one line beside the criterion or
   in Scope suffices. Use the detailed Requirement Trace for ambiguous requirements.
   Broad, risky or explicitly full plans require the Requirement Trace, input
   bounds and valid/invalid neighbors. Record four inventories for these plans
   only: sibling surfaces, deployed data and clients, lifecycle states, and
   the mutation each behavior's test must catch.
7. Do not mark `READY` if route, role, stop condition, required evidence,
   checks, or a disposition for any material spec/code gap is missing for
   implementation-bound work. Name the smallest executable
   end-to-end slice and verify its environment and validation surface are
   available before depending on them.
8. Reconcile criteria and decisions. Add a Decision Log for changed criteria,
   checks or a blocked run. Declare owner and satellites under Repos for a
   multi-repo plan. Set `CHALLENGED` or `READY`.
9. Ask only narrow blocking questions.
10. Return final status, blockers, and next action.

## READY Gate

A plan is `READY` only when `workflow/spec.md` § Minimal READY gate holds.

## Rules

- Do not implement.
- Do not create or update `docs/plan/` archives during planning.
- Do not create `REVIEW.md`.
- Do not ask whether to implement next.
- For autonomous plan-loop completion this contract is only the planning
  phase; the route must be `plan-implement`, which continues after the
  actual root `PLAN.md` is `READY`.

## Completion Evidence

A plan-loop pass is complete only when the handoff names the final
`PLAN.md` status (`READY` or `CHALLENGED`), any blockers, and the next
action.
