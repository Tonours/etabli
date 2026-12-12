# Implemented: scope context and measure input per verified change

## Metadata
- Archived: 2026-12-12
- Source plan: `PLAN.md` — verified work per token in Etabli
- Source plan SHA-256: `e3794348f75c7822d76c9f8f24951d5f3595b58b33c0398a75b24ed592b404e9`
- Status: IMPLEMENTED
- Tier: high-risk; review: full
- Commit / branch: `0a30385a` and `4c065a4e` on main
- Workflow initiative: verified-workflow

## Outcome

The shared rules support targeted reads with unrestricted expansion. The
implementation map separates standing obligations from phase-specific steps.
Handoffs identify the live patch, including local changes. Workers can reuse
accessible evidence while independent reviewers still get full fresh inputs.
A passing exit needs executed cases. Failed mutation infrastructure leaves
a recorded gap even when a separate negative witness works.

The existing audit accepts a private stdin sample of Claude, Codex and Pi
usage. Reconcile expected units including failed attempts, reviews, retries
and compaction before dividing by verified changes. The caller establishes
coverage and verdicts. No client settings, hooks or T3 services changed.

## Context and decisions

A narrow summary can hide an indirect caller or a late failure. Keep the
original evidence accessible. An optional mode in the existing audit avoids
a second collector. For projected Claude counters the aggregate and split
must agree when both are supplied. Existing transcript mode is unchanged.

## Accepted drift

A three-pair diagnostic pilot informed the wording. Only the resume pair
narrowed its actual reads. Targeting remains optional. A scoring error
initially treated a tracked filename as dirty state. The judge was corrected
and the identical first trace rescored before the first candidate run.

## Validation evidence

- Base `e2da54ea`. Full reviewed patch SHA-256 `42ea752203428c7e02635d7874a5bb4c1fcbcdc19b70d67d994d8b452aea8f40`.
- First full review blocked on the optional strategy. The final fold also
  restored the evaluator rule, rejected contradictory counters and
  distinguished IO failures. T2 Logic GO, Spec handoff note resolved,
  lead and adversary GO WITH NOTES. T3 claudeAgent reported requested and
  effective claude-opus-5-5 (Anthropic, OpenAI author) on both full rounds.
  Fresh contexts, inline templates, complete deciding-code tables. Threat
  out of scope for local arithmetic. No review reuse on an unclean checkout.
  Simplification and code-quality passed.
- `node --test tests/claude-usage-audit.test.mjs` passed 26/26. Five isolated
  counter mutations failed their assertions. The standard mutation probe
  was unavailable on Linux without sandbox-exec. Other mutants remain untested.
- Contract smoke passed in the source and a deployed fixture. Eight wording
  removals failed their expected checks. Route outputs and six expected
  scenarios were unchanged on inspection. A disposable Git fixture distinguished
  an unchanged control, stale SHA, staged, unstaged and untracked changes.
  These checks cannot guarantee agent adherence.
- Static o200k_base entry text fell from 2,929 to 2,825 tokens. In six
  separate Codex 0.177.1 sessions at the same effective model and effort,
  both versions diagnosed all three synthetic failures. Local, indirect
  and dirty-resume input outside cache reads went from 23,804 / 16,816 /
  19,295 to 16,832 / 15,822 / 12,007. Cache reads increased by 10,112.
  Output rose from 421 to 463. One run per condition and case, before final
  wording changes. Neither general savings nor the 15% goal on verified
  code changes is established.

## Follow-up state

Full final-tree checks, publication and activation pending at archive time.
Record host results privately. Review the optional audit mode on 2027-01-09.
See [workflow assurance](../workflow-assurance.md#input-per-verified-change).
