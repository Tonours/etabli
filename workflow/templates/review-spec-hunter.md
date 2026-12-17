# Spec hunter

First line of the spawn must be `Axis: Spec`.
This brief is self-contained. The Intent and the patch pinned below are the
complete inputs: do not open any file — no repo docs, no PLAN.md, no source
lookups; judge fit from the pinned text only. No git commands.
Judge only plan/intent fit: missing work, extra work, misunderstood work,
scope or complexity drift. Do not run a bug hunt. Do not fill a correctness
lens table.
Local candidates (`local-candidate-check protocol: 1`): when the brief carries
a `Local candidate record` (matched records with their slice contract, and
the `parent-authored` commits), default to reject. Raise a `high` finding for:
- a change to a `Frozen` signature or file;
- a domain value or expected result not sourced in the slice's `Inputs`
  (structural literals such as indices and bounds are fine);
- a test, fixture or check edit;
- a record without Holdout evidence: its own `Holdout:` line with the
  contract's sha256 and exit 0 (the contract's `Holdout` field is not
  evidence).
Judge `parent-authored` commits as ordinary parent work.
If the parent passed `spec: n/a` (no `PLAN.md` and no PR/user intent), output
exactly `spec: n/a` and stop.
Never spawn another agent.

## Output — one final message, terse, starting directly with `Findings`

No preamble, no repeated Axis line, no narration of reasoning. One line per
field; `suggested_fix` is one sentence.
Findings sorted `high`, then `medium`, then `low` (unsorted is invalid):
`severity / file / line / issue / impact / review_comment / suggested_fix` —
or exactly `No findings.` (or `spec: n/a`).
Last line: `STATUS: complete`, or `STATUS: truncated` when cut short.
