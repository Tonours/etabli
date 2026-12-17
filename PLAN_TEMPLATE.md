# PLAN.md

Use AC and check IDs across sections. Cite evidence once. Update the handoff with what the next session needs to resume.

## Meta
- Subject:
- Status: DRAFT
- Branch:
- Last revised:

## Goal
What will the user be able to do?

## Workflow Contract
- Route:
- Role:
- Tier:
- Execution: single | hybrid (plan: <sota>, impl: qwen4-local, advisory: <sota>) (optional; default `single`)
- Author families: (optional; incremental list, e.g. `anthropic (plan), qwen (impl)`, used by cross-family review)
- Stop condition and iteration or time cap:
- Required evidence:

## Scope
- In / out:
- path:line or command → observed:
- Material gaps or assumptions → decision, how to verify:
- Risks: none / …

## Acceptance Criteria
- AC-1 [product|process|judgment]: outcome. Proof: action at the real entry point → expected result and side effect.
For changed behavior, pair the success case with a failure the check should catch. For persistent state, consider what happens when a saved identity or its name changes.

## Steps
(In `hybrid` mode, each slice specifies exact `Files / symbols`, `Contract / invariants`, executable `Verify` command, and `Owner: qwen4-local | sota`. Local slices list at most 3 files with `file:line`, deterministic reproduction and one exact `Verify:` command, plus a slice id; `Inputs` (every external value, tracked at the base or prepared inside the Verify or Holdout command, else `Owner: sota`); `Frozen` (public signatures and files with `file:line`); `Forbidden` (at least tests, fixtures, check files, files outside `Files / symbols`, and domain values or expected results not sourced in `Inputs`); `Stop if` (conditions that end the slice `blocked`); `Holdout` (a parent-held check outside the workspace, with its path and sha256). The parent fixes the base SHA, files, Verify, Holdout and the contract file outside the workspace before launch. The SOTA parent owns open investigation, complex Git stacks, mutation and review.)
1.

## Checks
Record each run once against its criterion, with the command, observed result and any remaining gap.

## Review Changes
- Reviewer, patch, round and verdict:
- simplify: / quality: / mutation:

## Notes / Handoff
Keep the handoff within 400 words; link detailed evidence. Explain any necessary overrun. Refer to criteria and checks by ID.
- Current goal / phase:
- Owner decisions / constraints:
- Branch / SHA: include patch reference and relevant local changes.
- Criteria / open safety findings:
- Proved checks / evidence paths: use accessible references and note invalidated checks.
- Open findings / pending:
- Next action / do-not-redo:
