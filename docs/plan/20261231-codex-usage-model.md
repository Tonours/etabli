# Implemented: a codex review whose model is proven is no longer voided

## Metadata
- Archived: 2026-12-31
- Source plan: `PLAN.md` — `codexModels` resolves a usage record without a model through its turn
- Source plan SHA-256: `5e54c7c7ea5b76bf1ad7e096c04a86d06012a20a3f2ac38ec2071f3536242419`
- Status: IMPLEMENTED
- Tier: high-risk; review: full
- Commit: a7fc026730c39b44af88153717bfe927a2a08fde
- Workflow initiative: none

## Outcome
- `scripts/run-reviewer --runner codex`: a `token_usage_record` without a model takes the model of the `turn_context` with the same `turn_id`.
- Exit 4 stays when no record names a model, when such a record matches no context, and when any record names another model.
- Exit 4 also when codex says that it rerouted the model: on stdout, on stderr or in its session record.

## Context
- Of 103 local sessions of 2026-12-28 to 2026-12-31, CLI 0.180.0 writes a model on its usage records (70) and CLI 0.158.0 does not (18). The other 15 have no usage record.
- Every usage record without a model has a context with its `turn_id`.

## Decisions
### A reroute counts as another model
- Context: the context names the model that was asked. Before the fix, a rerouted answer of 0.158.0 was refused only because its usage records were blank.
- Choice: what codex says of a reroute joins the list of models, where it proves nothing.
- Rejected options: dropping blank values, which would accept a record that matches no turn.
- Consequences: an unrelated codex error that speaks of a reroute voids the review. The text of a prompt or a review does not. A line of stderr that quotes the word, such as a failed command, does.

## Validation Evidence
- `node --test tests/run-reviewer.test.mjs`: red first with the observed message, then 47 of 47.
- Real reviews by codex CLI 0.158.0 with `gpt-6-astra`: exit 0. Their session records, read by hand, hold no other model.
- `scripts/verify-agentic-infra core`: 20 of 20. `shell-docs`: 43 of 44; `pr-review-signals-smoke` missed a 6 s limit under load and passes twice alone.
- `mutation: unavailable (a denied write does not stop the writer on this macOS)`. By hand, 17 of 17 mutants killed.
- `simplify: clean`. `quality: pass` (`code-quality`).
- Plan adversary `zai/glm-5.4`, two passes, CHALLENGED twice, findings folded, no high left open.
- Round 1: Logic GO, Spec 2 medium, Threat GO WITH NOTES (all `zai/glm-5.4`), code adversary `gpt-6-astra` GO. One Threat finding proven and fixed.
- Round 2: Logic BLOCK on an open question, Spec 1 medium, Threat 1 high (all `zai/glm-5.4`), code adversary `gpt-6-astra` GO. The other shapes of a reroute were reproduced on a fake codex and fixed. No review followed that last fix (ADR-0075).
- PR review: 1 high. The check of stderr knew only the words `model rerouted`. Reproduced with another wording (exit 0), then fixed: any line of stderr that speaks of a reroute voids the review.
- Escaped-defect replay with `gpt-6-astra`: A hit, B hit, `replay: unavailable (C and control D ended twice in STATUS: truncated)`.

## Follow-up State
- Remaining risks: no real reroute was observed, so its shapes come from the strings of the CLI. A server that changes the model without a word stays invisible with CLI 0.158.0.
