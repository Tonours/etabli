# Implemented: standard plans pair each behavior with its proof

## Metadata
- Archived: 2026-11-29
- Source plan: `PLAN.md` — Standard plans and review records
- Source plan SHA-256: `a81149a059a16d8f7564181411cd001bc77040dc76f99cbd0c1da4f2aae45f5d`
- Status: IMPLEMENTED
- Tier: high-risk; review: full
- Commit / branch: `5b590188` on `refactor/workflow-plans`, base `6c18da3b`
- Workflow initiative: standard-workflow-plans

## Outcome

The short plan has nine sections. Each criterion names an observable proof.
Full plans keep the requirement trace and four inventories. Native Durable
plans retain every previously writable section. The deployed scaffold tolerates
synonym reordering. File archives require an unambiguous tier/review pair
before the CLI removes the active plan.

## Decisions

Keep the detailed identity check in the planning contract and use the
standard template as a short prompt. The historical cache example missed
reassignment even with a general identity reminder. Both replay sessions
read the planning contract. Source fallback applies the same mandatory
checks when the selected template is missing.

The November 24 council archive records one fresh review. The original plan
and PR do not establish the reviewer's family or the author's Spec check.
Its exposure remains unknown in the existing December 21 cohort.

## Validation evidence

- The new archive regression failed on the base. The final CLI accepts the
  five allowed pairs and rejects ambiguous, missing or misplaced fields.
  A newly deployed consumer refused the historical prose label and retained
  the exact root bytes. Its corrected retry completed.
- The scaffold smoke accepted reversed glossary synonyms. Removing the
  standard-review heading or the proof field made the smoke fail.
- The 26 path tests, Pi archive test and two Durable plan tests passed.
  A complete local run covered 50/50 checks before the archive. The final
  pre-push group result is recorded in the PR.
- Plan adversary promoted snapshot `623909ae` after the first pass identified
  the native consumer. T1 clarified the full trace and archive compatibility.
  T2 reviewed cumulative patch `b39339e1` with fresh Logic and Spec and
  a cross-family adversary on Claude Opus 5.5. Logic completed its five
  deciding-code rows. The final verdict was GO WITH NOTES. The legacy flat format accepts a loose
  list of fields until body text or a heading starts.
- simplify: removed redundant high-risk prompts from the standard plan.
  quality: pass (code-quality). mutation: unavailable (Linux has no sandbox-exec).

## Follow-up

The two paired planning examples used one session per task and configuration.
The final reassignment clause has no new model replay. The measured prompts,
times, word counts, case-by-case results and primary sources are in the
[research note](../research/20261129-etabli-workflow-modeles-recents.md).
