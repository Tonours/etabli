---
status: superseded by ADR-0072
date: 2026-12-15
tags: [workflow, models, pi, local-models, advisory]
affected_components: [workflow/runtime/model-routing.json, scripts/sota-advise, tests/sota-advise-smoke.sh, workflow/runtime/agentic-infra-checks.tsv, workflow/spec.md, workflow/skills/plan-loop.md, workflow/skills/implementation-loop.md, workflow/skills/orchestration.md, workflow/skills/adversary.md, PLAN_TEMPLATE.md, PLAN_TEMPLATE_FULL.md, skills/shared/plan-loop/SKILL.md, skills/shared/implement/SKILL.md, skills/shared/plan-implement/SKILL.md, skills-lock.json, pi/extensions/__tests__/settings-consistency.test.ts, tests/workflow-contract-coverage-smoke.sh]
superseded_by: ADR-0072
---

# Support hybrid SOTA planning with local Qwen4 implementation and read-only SOTA advisory

With opt-in `Execution: hybrid`, SOTA models author atomic `PLAN.md` slices and perform independent cross-family review. The host-local Pi model `basalt-local/qwen4-35b-a3b-abliterated` (`family: qwen`) executes bounded slices and daily `small` and `bounded-fix` tasks in a standalone Pi parent session or a single foreground T3 `delegate_task`. This lets local Pi handle bounded work while preserving a review route independent of every author.

Read-only SOTA advice runs through `scripts/sota-advise` in standalone Pi or is adjudicated by the T3 parent. The five triggers are two failed attempts on the same hypothesis, three identical red checks without a new diff, plan drift, more than 12 tool turns without passing slice verification, and a policy or guard block. The cap is two verdicts per slice and three per run, with uniform `blocked` status on exhaustion. The CLI isolates MCP and hooks, uses a `TERM` → `KILL` watchdog, and requires exactly one of `CONTINUE_WITH_FIX`, `AMEND_PLAN`, `ESCALATE_IMPLEMENTER`, or `ASK_USER`, followed by a final `STATUS: complete`. Before accepting `AMEND_PLAN`, `ESCALATE_IMPLEMENTER`, or a fallback implementer, the parent requires a non-empty `author_family_routes` intersection across the existing authors and candidate.

## Observed evidence

- Phase 0 passed 4/4 trials on `basalt-local/qwen4-35b-a3b-abliterated`, with `codemode` 2/2 in 4–6 s and native `read,bash,edit,write` 2/2 in 5 s, with zero comments added. The trials confirmed that ADR-0061's `codemode.mode: "only"` and `defaultThinkingLevel: "low"` work with Qwen4 without a `-codemode` opt-out.
- Live `scripts/sota-advise` checks exited 0 with both runners. Codex took 18 s and reported `EFFECTIVE_MODEL: unknown`, so family attribution uses the runner and requested model conservatively. Claude took 4 s and reported `EFFECTIVE_MODEL: claude-sonnet-5-5`.

## Considered options

- Defer a custom Pi advisory or subagent extension until weekly demand is demonstrated, in line with ADR-0035 and ADR-0058.
- Keep `qwen4_local` out of the `adversary-model-policy.json` `frontier_pool` and out of `pi_enabled_models`. It is a host-dependent executor, so it stays outside the frontier verifier pool and managed Pi defaults.
- Keep host-local `basalt-local` credentials out of tracked `pi/models.json`.

## Consequences

This complements ADR-0029, ADR-0052, ADR-0058, and ADR-0061 without superseding them. Work-org PRs, commits, Linear, and review comments continue to omit `qwen` and `basalt-local`.

**Review date: 2027-01-14.** Audit slice completion without escalation, advisory utility versus SOTA takeover, and first-round cross-family `GO` rates. Delete `scripts/sota-advise` and the hybrid contract if they see less than weekly use.

## Hybrid review and slice boundaries

A standard hybrid run uses the same frontier adversary and full review gates as high-risk. Select each pass from the intersection of eligible routes for all author families and require effective provenance. Local slices list at most three files with `file:line`, a deterministic reproducer and one exact `Verify:` command. The SOTA parent owns open investigation, complex Git stacks, the mutation probe and review.
