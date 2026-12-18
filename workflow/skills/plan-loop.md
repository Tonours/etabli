# Plan Loop Contract

## Source resolution

Use the compact form below for ordinary interactive plans. For broad or high-risk work or a requested detailed plan, open PLAN_TEMPLATE_FULL.md and switch to it if the scope expands.

Resolve a missing full template at the same relative path in the active harness home (Pi: ~/.pi/agent/, Claude: ~/.claude/, Codex: ~/.codex/), then in the remaining Pi and Claude copies. If absent, record the missing path and use the compact form with the full planning checks below.

## Compact plan

    # <goal>
    - Status: DRAFT
    - Branch: <branch>
    - Last revised: YYYY-MM-DD

    ## Goal and scope
    Outcome, bounds, route, role and stop condition.

    ## Steps
    Smallest changes in order. Name affected paths and cite the facts they depend on.

    ## Checks
    Pair each criterion with an entry point, action, expected result and a failure the check must catch. Trace checks back to criteria and flag missing coverage.

    ## Risks and decisions
    Assumptions, risks and decisions with evidence where applicable. Record none if empty.

Under Risks and decisions, use `### Decision Log` and `### Review Changes` when needed. When work must resume, use `### Notes / Handoff` there with the fields and limits in workflow/skills/implementation-loop.md § Standing rules.

## Required Sequence

1. Inspect Git state and decisive sources. Separate observed facts from assumptions. Cite each fact used by a requirement, step or check with path:line or a command and observed output. For a full plan, record source freshness, conflicts and precedence, classify criteria, note missing test setup and name the matching domain skill or none.
2. Start the root plan as DRAFT on the current branch. Resolve material requirement gaps beside the relevant step or check. For full plans put them in the requirement trace.
3. Cover relevant permission, dependency, input and recovery cases. Record four inventories for full plans: sibling surfaces and inverse operations, deployment state, lifecycle states and tests with defeating mutations. State which inventories do not apply and why. For compact plans include only relevant cases beside their checks. For persisted lookups keyed by changeable names, verify the decision after another entity takes the name.
4. Verify the smallest end-to-end slice and its environment. Apply the READY gate in workflow/spec.md. Resolve blocking questions before marking the actual plan READY. When `Execution: hybrid` targets `qwen4-local`, READY requires every local slice to be atomic and self-contained with exact `Files / symbols`, `Contract / invariants`, executable `Verify` command (success + failure case), and slice `Owner` (`qwen4-local` or `sota`). Each bounded hybrid slice states at most 3 files with `file:line` entries, one exact `Verify` command whose reproduction is deterministic with no open investigation, and no complex Git stack; the parent runs the mutation probe and the review. A `qwen4-local` slice also states a slice id; `Inputs` (every external value, tracked at the base or prepared inside the Verify or Holdout command, else `Owner: sota`); `Frozen` (public signatures and files with `file:line`); `Forbidden` (at least tests, fixtures, check files, files outside `Files / symbols`, and domain values or expected results not sourced in `Inputs`); `Stop if` (conditions that end the slice `blocked`); `Holdout` (a parent-held check outside the workspace, with its path and sha256; for CLI or HTTP entrypoints, the Holdout must execute the real entrypoint on both a happy-path `exit 0`/`2xx` and an error/edge case, and `Verify` must not trigger a side-effecting `main()`). Before launch the parent fixes the base SHA, files, Verify, Holdout and the contract file, also outside the workspace.

## Completion Evidence

Return status, blockers and next action. Planning writes only the active plan. A plan-only request stops here without asking whether to implement. An autonomous `plan-implement` run continues from the covering READY plan.
