# Adversary Review Contract

Shared contract for adversarial review of the active root `PLAN.md` and of
implementation diffs (code-diff mode).

Runtime adapters may add tool syntax or source-resolution details. They must not
change the review gate.

## Purpose

Stress-test an implementation-bound plan before editing, and the implementation
diff after review. The adversary pass catches blockers, weak assumptions, missing
checks, edge cases, plan drift, and simpler or safer routes.

## Required Behavior

1. Inspect repo state enough to judge plan drift.
2. Freeze the actual root `PLAN.md` and capture its hash before
   dispatch (`shasum -a 256 PLAN.md`).
3. Stop if `PLAN.md` is missing.
4. Review for:
   - blockers;
   - weak or unstated assumptions;
   - missing validation or weak required evidence;
   - edge cases;
   - plan drift against current repo state;
   - simpler or safer approaches;
   - named files/areas for risky changes — block `READY` when a risky
     change names none (this checklist owns the check; no fuzzy gate);
   - full plans: missing or incomplete inventories of sibling surfaces, deploy state,
     lifecycle states or per-behavior test mutations;
   - plan mode: re-open each cited Observed Fact — a contradicted fact, or a
     fact an AC, step or check depends on with no `path:line` or command
     source, is a finding.
5. Do not implement.
6. Do not create `REVIEW.md` or any secondary active artifact.
7. Decide each finding as accepted or rejected with concrete evidence.
8. Fold accepted findings into `PLAN.md`.
9. Keep `Status: READY` only if no blocker or high-severity issue remains.
10. Otherwise set `Status: CHALLENGED`.
11. Record accepted deltas under Review Changes before fresh approval (a subheading in a compact plan),
    with the pass's model, captured hash and verdict; never recalculate a
    changed snapshot to make an old verdict current.
12. Return accepted findings, rejected findings, final plan status, and next
    route.

Plan-mode verdicts are `READY` or `CHALLENGED`; code-diff verdicts are `GO`,
`GO WITH NOTES`, or `BLOCK`.

## Completion Evidence

Adversary passes run inside the loop's BOUNDED review machine
(`workflow/skills/review-rounds.md` T/D table): high-risk and standard hybrid T rounds use fresh hunters plus the
adversary. Ordinary D rounds add the adversary after a findings round or for a
contractual delta. Apply the narrow follow-up exception in that contract only
after a clean cumulative review. An implementation loop can
count the adversary pass as complete only when the final handoff names:

- adversary result;
- accepted findings;
- rejected findings;
- final `PLAN.md` status;
- whether implementation may continue.

## Code diff mode

The same adversarial gate applies to the implementation diff, not only the
plan. Required at high-risk and standard hybrid after fresh-context review (Logic + Spec hunters, then lead):

1. Input: the implementation diff against the branch base (`git diff <base>...HEAD`
   when shipping), plus the active `PLAN.md` (or acceptance criteria if archived).
2. **Runner independence (tiered hard gate, per implementation-loop risk
   tiers):**
   - **High-risk and standard hybrid: cross-family frontier required.** Read-only, name
     `adversary_model` in the handoff.
   - **Answered without provenance or truncated:** a route returned a
     review, but its effective model is not proven or the output is cut
     short: rerun once; still unproven or truncated → `blocked`, never a
     fallback.
   - **Technical unavailability:** the runner produced no review (launch
     error, network, auth, quota or rate limit, or a timeout of at least 30
     minutes fixed before launch and never shortened). Try every eligible
     route once, with one retry on a transient error. All unavailable:
     high-risk and standard hybrid → `blocked`; standard single → one fresh labeled `same-family` review,
     recorded as `cross_model: unavailable (<category>)` with
     a residual-risk line in the final report.
     Keep each attempt's route, command, deadline, duration and result in
     the run's evidence; committed files carry the category only.
   - A `BLOCK` verdict, high findings or a wait under the deadline are never
     unavailability (items 4 and 6).
   - **Forbidden at every tier:** a single same-family pass presented as
     independent review. Stop as `blocked` (autonomous **and** supervised).
   - **Other tiers:** small skips this pass (its self-review covers it); standard
     single and a bounded fix have their one fresh-context review instead, cross-family
     required at standard single while a route is available, preferred for a bounded fix.
     A same-family one only when labeled `same-family`, never as independent:
     the only single-pass same-family exception; a high finding upgrades a bounded fix to standard.
3. Hunt for: correctness bugs, regressions, unhandled edge cases, acceptance
   criteria not actually met, client-controlled inputs that decide access,
   entry points to the same asset the change leaves ungated, silent scope
   drift, unrequested abstraction or new dependency, reinvented
   stdlib/native feature, and simpler or safer
   implementations that were overlooked (same rungs as implementation-loop 12b).
4. **Arbitration of findings:**
   - `low` / `medium`: implementer may accept or reject with concrete evidence.
   - `high`: accept/reject via a **cross-model** pass (standard single: a cross-family
     D1 reviewer, else high-risk). The implementer alone must not close a high finding.
   - Record decisions in Decision Log / handoff.
5. Fold accepted findings as fixes; re-run checks after any fix.
6. Verdict: `GO`, `GO WITH NOTES`, or `BLOCK`. A surviving blocker stops the
   run as `blocked`.

## Cross-harness frontier pool

`workflow/runtime/adversary-model-policy.json` is the canonical model pool.
A cross-family pass is a pool invocation from any harness, not an agent
capability: invoke a pool route of non-author family, observe what actually
ran, and record it. Selection depends on the effective model families of
every author of the work, not on the harness currently driving the workflow:

1. exclude every family that authored the work, a handover from another
   harness included, and keep only routes listed for each of them in
   `author_family_routes` of `workflow/runtime/model-routing.json`; no route
   left means `blocked`. In `Execution: hybrid`, `Author families` includes
   the SOTA planner, `qwen`, and any SOTA family that authored an `AMEND_PLAN`,
   `ESCALATE_IMPLEMENTER`, or fallback slice; advisory passes never count as
   independent cross-family reviews;
2. choose a configured route from the strongest available frontier pool;
3. prefer a direct provider route over an aggregator route;
4. record the model provenance (requested and effective model, provider,
   family, runner) in `PLAN.md` § Review Changes, effective values copied from
   the harness's own record;
5. treat missing effective-model provenance as `blocked`, even when the model
   was requested successfully.

Plan mode: the pass that counts must be cross-family with provenance
recorded; a same-family pass is a labeled supplement only and never
satisfies the independence requirement. The parent verifies
`effective.family` is none of the author families before counting the pass.

`configured_unverified` means the route exists in the local catalog or harness
configuration. It is not proof that credentials, quota, or a live call work.
Never describe the JSON order as a benchmark ranking.
