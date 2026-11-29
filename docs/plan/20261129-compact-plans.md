# Implemented: shorten interactive plans and follow-up reviews

## Metadata

- Archived: 2026-11-29
- Source plan: `PLAN.md`
- Source plan SHA-256: `a11f8297605f41413c6241c2e0963f8fa437297cf766b3a528f0aa4c8f575eb5`
- Status: IMPLEMENTED
- Tier: high-risk; review: full
- Commit / branch: `9bfc9c8b` on `perf/workflow-context`

## Outcome

Ordinary interactive plans use four headings and pair requirements with expected proof. Broad or high-risk work uses the full plan. Durable still obtains its fields from the native template. After a clean cumulative review, an identical Git tree can keep the verdict once the focused check passes. An eligible correction to one note takes one fresh Logic review limited to the delta. The first cumulative review and material changes keep their ordinary gates.

## Decisions

No new template file, runner or review axis. The only path exception for the focused pass is a regular research Markdown report directly under `docs/research/`. Archives, ADRs, tests and meaningfully changed behavior use the ordinary review. Exact-tree reuse requires an unchanged base and an ancestor reviewed head. An old baseline revert cannot supply that evidence.

## Evidence

- Plan adversary challenged two versions, including eligibility and scope ambiguity. A third cross-family pass marked the pinned revision READY.
- The clean candidate passed the scaffold, deployed contract, entry budget and plan cleanup smokes. The native Durable plan tests passed 2/2.
- The disposable fixture accepted all three statuses via the real reader, retained the plan on a wrong archive hash, and cleaned up on the exact hash. Git distinguished a baseline revert, an added line and a mode change from the reviewed tree. An identical tree without matching ancestry was ineligible.
- T1 Logic and Spec reviewed the pinned delta. Follow-up edits restored source citation and full-plan evidence and clarified that the ordinary D-round adversary requirement has a narrow exception. The final independent adversary accepted those dispositions.
- `simplify: clean`. `quality: pass` by checking the sibling contracts and scaffold assertions. `mutation: unavailable` on this Linux host. The manual negative controls exercised tree equality and archive identity.
- The static comparison is reproducible from Git. Standard plan through implementation moved from 7,730 to 7,257 tokens in this follow-up. The audit records the earlier baseline and its measurement limits. [Audit](../research/20261129-workflow-token-audit.md)
