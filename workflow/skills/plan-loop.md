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
    Atomic slices in execution order. Each slice names: goal, exact target files/symbols, contract & out-of-slice bounds, one focused check command (happy + failure/edge), and status (`pending` | `done`).

    ## Checks
    Pair each criterion with an entry point, action, expected result and a failure the check must catch. Trace checks back to criteria and flag missing coverage.

    ## Risks and decisions
    Assumptions, risks and decisions with evidence where applicable. Record none if empty.

Under Risks and decisions, use `### Decision Log` and `### Review Changes` when needed. When work must resume, use `### Notes / Handoff` there with the fields and limits in workflow/skills/implementation-loop.md § Standing rules.

## Slice design (small-model & context-safe)

Every plan must be executable slice-by-slice by a small local model (64K working budget) or a fresh resumed session without re-exploring the repo:

- **Hard slice budget:** target **1–2 files** and **<= ~150 changed lines** per slice, with **one exact check command** that must pass before advancing.
- **Interface-first sequencing:** split multi-concern work into sequential slices — (1) types/schema/contracts, (2) pure core logic + unit test, (3) CLI/HTTP/UI wiring, (4) integration/e2e check. Never bundle all layers into one slice.
- **Zero-guesswork spec (hybrid-ready):** name exact file paths, exported signatures, JSON response envelopes, DOM IDs, key invariants, verified build/typecheck/test commands, and explicit **out-of-slice** boundaries so a local implementer spends zero turns on discovery or type-shim trial-and-error and uses targeted `edit` hunks.
- **Falsifiable checks at the real boundary:** pair every behavior slice with a happy-path assertion and at least one failure/edge case; assert **positive live state before cleanup** (e.g. `scene.children.includes(group)` before `dispose()`, combo/timer still active on `tick + 1` before testing expiry, distinct single-use resolvers in async race tests). When a slice wires an entrypoint (CLI, HTTP, UI), the check must execute that real entrypoint rather than an internal import alone. For persistent web/CLI apps, default to `127.0.0.1` + a file-backed DB (never `:memory:` in the CLI entrypoint), close the DB if server bind throws, enforce `Content-Type` and payload bounds, and prove persistence across a **server restart** (not just a page reload).
- **UI / 3D visual & state invariants:** for browser/canvas/3D slices, explicitly specify the coordinate-frame & visibility invariant (camera forward axis matches spawn sign so threats stay visible before impact, scene root and lights attached to `scene`), full state-to-DOM sync across transitions (title/start → active HUD → end/gameover overlay → restart back to active), multi-row populated views (>= 3 items + narrow viewport check for list/table UIs), and ephemeral-port (`port: 0`) browser verification with on-disk screenshot capture and visual inspection.
- **Resumable external memory:** keep `PLAN.md` self-contained so compaction or a model switch can resume cleanly at the first `pending` slice.

## Required Sequence

1. Inspect Git state and decisive sources using targeted reads (`offset`/`limit`, `grep`); separate observed facts from assumptions. Cite each fact used by a requirement, step or check with path:line or a command and observed output. For a full plan, record source freshness, conflicts and precedence, classify criteria, note missing test setup and name the matching domain skill or none.
2. Start the root plan as DRAFT on the current branch. Resolve material requirement gaps beside the relevant step or check. For full plans put them in the requirement trace.
3. Cover relevant permission, dependency, input and recovery cases. Record four inventories for full plans: sibling surfaces and inverse operations, deployment state, lifecycle states and tests with defeating mutations. State which inventories do not apply and why. For compact plans include only relevant cases beside their checks. For persisted lookups keyed by changeable names, verify the decision after another entity takes the name. For a change to CLI argument parsing, complete § CLI argument parsing. For an additive JSON API change, complete § Additive JSON API changes. For a change that adds or shares client-side state, complete § Client-side state.
4. Decompose work per § Slice design, verify the smallest end-to-end slice and its environment, and apply the READY gate in workflow/spec.md. Resolve blocking questions before marking the actual plan READY.

## CLI argument parsing

Only for an order that changes how a CLI parses its arguments. Complete it in the plan before READY:

- **Callers:** list with path:line the production callers that forward free text, including generated commands and wrappers. For each wrapper, name every implementation it can select, older ones included. If none, record the search that shows it.
- **Expected behavior:** for each affected boundary, record the exit code, the output stream and the value received. Cover these cases and say why any does not apply:
  - help combined with an invalid flag, in both orders;
  - a repeated flag, and a flag whose operand is missing or looks like a flag;
  - a numeric operand that is empty, zero, negative, at a limit, `NaN` or `Infinity`;
  - literal text after `--`, including text that looks like a flag.
- **Real caller:** send flag-like text through the real caller and check what the implementation receives. A direct CLI call does not cover this. When both old and new implementations are supported, run the case against both.
- **Before first submission:** name the focused tests for these cases and their command. They run green before the change is first submitted for review. They add to the existing CI, review, scope and proof requirements and replace none.

## Additive JSON API changes

Only for an order that adds an optional field or a newly accepted value to JSON that one program sends to another. Complete it in the plan before READY:

- **Wire contract:** name with path:line the changed field, the code that produces it and the code that consumes it, older supported versions included.
- **Cases:** select them from what the code accepts today and from the field's contract. Write each payload and its expected result, and say why any case does not apply:
  - the new field or value when valid, and at each valid edge;
  - for a newly accepted value, the values that the field accepted before: all of them when they are few, otherwise one of each kind and the limits;
  - the field absent, with every kind of value that existing payloads carry;
  - the field empty, null and malformed. For a list or map, also one payload per kind that puts such an entry next to valid ones, an empty entry included.
- **Real boundary:** send each payload as JSON through the real consumer, or read it from the real producer, and check the visible result. A type check or a direct call to a helper does not cover this. When an older version is supported on either side, run the cases that can reach it against that version too.
- **Schema claims:** when a schema, description or doc states a constraint on the field, find the code that enforces it, cite it with path:line and send a payload that breaks the constraint through that path. If nothing enforces it, plan to enforce it or to correct the text.
- **Before first submission:** name the focused proofs and their command. Every proof passes before the first review request. After a review fix, rerun every proof it affects. They add to the existing CI, review, scope and proof requirements and replace none.

## Client-side state

Only for an order that adds or shares client-side state: a UI toggle, draft, dialog or result kept on screen, or a cached server answer read by more than one view. Complete it in the plan before READY:

- **Table:** one row per state, one column per case below. Each cell gives the expected behavior for every part of the case and names the test that proves it. Mark a part that cannot happen `n/a`, with the reason in a few words. End the table with the line `After a finding: § Client-side state`, since the plan is what stays open during review.
  - the subject changes: another record, the same id in another collection, an id that changes type, an empty id;
  - the same subject is refreshed;
  - the user or session changes;
  - a request is pending, is retried, or fails;
  - only part of a batched request fails;
  - an older request answers after a newer one;
  - the item moves to another view, or changes type.
- **Failures:** list them by class (temporary, refusal, invalid, unknown) from the code that maps errors, cited with path:line, not by one status code. For each class, say what happens to what is on screen and to what the user typed.
- **Before first hand-over:** every test the table names exists and passes before the change is first submitted for review. They add to the existing CI, review, scope and proof requirements and replace none.
- **After an accepted finding on such state:** name the class the finding belongs to, go through the table for its neighbors, then fix and test the whole class in that round. The hand-over names the neighbors checked.

## Completion Evidence

Return status, blockers and next action. Planning writes only the active plan. A plan-only request stops here without asking whether to implement. An autonomous `plan-implement` run continues from the covering READY plan.
