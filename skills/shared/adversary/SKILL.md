---
name: adversary
description: Challenges a plan, design or diff. Use for adversarial review, not routine review or drafting.
argument-hint: "[optional: path to the plan file, defaults to ./PLAN.md; or --code-diff for post-implementation]"
allowed-tools: [Read, Edit, Glob, Bash]
---

# Adversary

Follow the shared contract in `workflow/skills/adversary.md`. The routing map
`workflow/spec.md` wins on conflict; open it only when the route or a gate is
in doubt.

Resolve the same path in the workspace, then the active harness home (Codex: `~/.codex/`), then remaining `~/.pi/agent/` and `~/.claude/` copies. If absent, stop with `SHARED_CONTRACT_MISSING`.

## Gates

- `PLAN.md` remains the only active execution artifact in plan mode.
- Code-diff mode follows `workflow/skills/adversary.md` runner independence:
  **high-risk** requires cross-family frontier; **small** and **standard** skip it
  (standard has its one review per `workflow/skills/review.md` § Standard
  review). An answer without provenance, or
  truncated, is rerun once; still unproven or truncated → `blocked`, never a
  fallback. The pass runs after Logic+Spec lead review; a single same-family
  pass cannot replace it.
- Name `adversary_model`.
- Record the pre-dispatch plan SHA-256, effective model family, verdict and deltas in Review Changes.
- High findings: the implementer alone never closes one. A rejected one goes to
  round 2, and `workflow/skills/review-rounds.md` settles what is left.
- Plan-mode adversary is required before implementing at high-risk.
- Use `review` for the primary post-implementation code review; code-diff
  adversary is the independent second pass on the same diff.
- The reviewer runs read-only: it judges, it never edits. The author folds
  accepted findings.

## Runners

Select the eligible family, harness and effective model per `workflow/skills/adversary.md` § Cross-harness frontier pool. Resolve the model IDs from `workflow/runtime/model-routing.json` and the pool from `workflow/runtime/adversary-model-policy.json`. Run it with `scripts/run-reviewer --runner codex|claude|pi --model <model> --prompt-file <brief>` (outside Etabli `~/.pi/scripts/run-reviewer`): read only, bounded, and it prints the effective model. Requested IDs alone are insufficient evidence.

## Procedure

1. Plan mode: freeze the plan (argument path, else `./PLAN.md`; absent → run
   `plan-loop` first), capture the hash, dispatch the reviewer.
   Code-diff mode: apply the tier gate above, then review the cumulative
   `git diff <base>...HEAD`, or in round 2 what `workflow/skills/review-rounds.md`
   says it covers (+ archived acceptance criteria when `PLAN.md` is gone).
2. Relay the reviewer's findings verbatim, attributed to the effective model.
3. React as the author: agree or refute each finding with concrete evidence;
   the reviewer is a peer, not an oracle.
4. Fold accepted findings (plan sections or code fixes), record the pass in
   `## Review Changes`, keep `READY` only if no blocker or high finding
   survives; material deltas need a fresh pass, two per plan at most. Never stamp
   a new hash onto an old verdict.
