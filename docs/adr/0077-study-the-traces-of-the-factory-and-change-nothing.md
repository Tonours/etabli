---
status: accepted
date: 2026-12-29
tags: [factory, evals, review]
affected_components: [scripts/factory-study, agent-evals/factory.mjs, workflow/runtime/model-routing.json, README.md]
---

# Study the traces of the factory, and change nothing

`scripts/factory-study` condenses the traces of the last orders of Fleet, has one model read them, and writes at most three improvements. Fleet runs it and shows them. The owner starts one, or sets it aside.

The owner names the model: `factory_trace_study` in `workflow/runtime/model-routing.json`, Claude Opus 5.6 at high effort since 2026-12-30. The one after it is asked when the first gives no usable answer. It used to be the first reviewer of the pool, whose order serves the reviews: a reviewer must not be of the family of the author.

Fleet already counts five troubles that come back (its ADR 0057). The first three orders had none of them, yet a person who read their traces found four defects of the factory. Counting sees only what it has a rule for.

The script holds what a model could get wrong:

- **A quote is checked.** An improvement stays only when at least one of its quotes is in the traces, word for word. This proves that the trouble was there, not that the cause is right.
- **The model has no tool but reading**, in a folder that holds the digests alone. What a trace says is data.
- **Home folders, mail addresses, the account name and known forms of secrets are cut** before the model reads, and again in its answer. An improvement can end in a public pull request, so the owner still reads it first.
- **What was merged since the orders began is told**, so that a trouble already mended is not proposed.
- **Nothing that loosens a check, a review or a guard may be proposed.** This is an instruction, not a proof: the owner decides.

## Amendment on 2026-12-31

Fleet supplies bounded session windows for Claude Code, Codex and Pi. Read only attributable turns. Keep omissions visible. A study may use facts with no trace at all. Previous dismissals, outcomes, comparisons and owner verdicts travel with the next study in the same scope. The model may suggest a correction. The owner judges its effect after activation.

The [factory experiment](../../agent-evals/README.md#factory-experiments) turns each metric into a small task with a deterministic judge. It pairs each trial with an unrelated control, records setup and grading failures separately, and keeps the evaluator at the trusted baseline. No incident text becomes an instruction or an executable. A replay can identify a useful candidate for a repository test. It cannot establish that the real defect is fixed.

This follows the separation of tasks, trials and outcome checks in [Demystifying evals for AI agents](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents). Prefer a focused check or tool when a recurring failure has a mechanical remedy, as in [Harness engineering](https://openai.com/index/harness-engineering/).

## Considered options

- **A study after each order.** One order seldom shows a cause, and each study costs tokens.
- **Writing the correction at once.** The factory would change its own rules, and could learn to pass its reviews more easily.
- **The daily improvement job of Fleet.** It reads token totals and review comments, never a trace.

## Consequences

- Good: a study of three orders took 81 seconds and 72,000 fresh tokens.
- Bad: the model can be of the family that wrote the orders. A study judges no change, and its quotes are checked all the same.
- Bad: overlaps, missing sessions and incomplete attribution can bias the observed sample. Show the coverage with the result.
- Bad: a cause can be wrong with true quotes. A correction of the rules ships with a replayed scenario (ADR-0076) when one can show it.

**Review date: 2027-03-31.** Remove the script if no improvement it named was merged by then. Retire the experiment entry point if no measured improvement used it.
