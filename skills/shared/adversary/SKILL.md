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
  **high-risk** and **standard hybrid** require cross-family frontier; **small**
  and **standard single** skip it (standard single has its one review per `workflow/skills/review.md` § Standard
  review). An answer without provenance, or
  truncated, is rerun once; still unproven or truncated → `blocked`, never a
  fallback. The pass runs after Logic+Spec lead review; a single same-family
  pass cannot replace it.
- Name `adversary_model`.
- Record the pre-dispatch plan SHA-256, effective model family, verdict and deltas in Review Changes.
- High findings: accept/reject via cross-model (standard single: a cross-family D1
  reviewer, else high-risk), not the implementer alone.
- Plan-mode adversary is required before implementing at high-risk or standard hybrid.
- Use `review` for the primary post-implementation code review; code-diff
  adversary is the independent second pass on the same cumulative diff.
- The reviewer runs read-only: it judges, it never edits. The author folds
  accepted findings.

## Runners

Select the eligible family, harness and effective model per `workflow/skills/adversary.md` § Cross-harness frontier pool. Resolve the model IDs from `workflow/runtime/model-routing.json` and the pool from `workflow/runtime/adversary-model-policy.json`. Bind the read-only command to the chosen harness, e.g. `codex exec --sandbox read-only --model <model>` or `pi -p --no-session --tools read --model <provider/model>`. Requested IDs alone are insufficient evidence.

## Procedure

1. Plan mode: freeze the plan (argument path, else `./PLAN.md`; absent → run
   `plan-loop` first), capture the hash, dispatch the reviewer.
   Code-diff mode: apply the tier gate above, then review the cumulative
   `git diff <base>...HEAD` (+ archived acceptance criteria when `PLAN.md` is
   gone).
2. Relay the reviewer's findings verbatim, attributed to the effective model.
3. React as the author: agree or refute each finding with concrete evidence;
   the reviewer is a peer, not an oracle.
4. Fold accepted findings (plan sections or code fixes), record the pass in
   `## Review Changes`, keep `READY` only if no blocker or high finding
   survives; material deltas need a fresh pass. Never stamp a new hash onto an
   old verdict.
