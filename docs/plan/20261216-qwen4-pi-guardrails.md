# Implemented: Qwen4 Pi guardrails and hybrid frontier gates

## Metadata
- Archived: 2026-12-16
- Source plan: `PLAN.md` — Qwen4 Pi guardrails and hybrid frontier gates
- Source plan SHA-256: `aba39d7370dc0c37ef46046559b75588fb6c07210c48f69cd904744704c3e18f`
- Status: IMPLEMENTED
- Tier: high-risk; review: full
- Commit / branch: `feat/qwen4-pi-guardrails-hybrid-calibration`, code complete at `e89ab8f3`
- Workflow initiative: none

## Outcome
- A Pi extension stops local Qwen4 on the third identical consecutive tool call or the third consecutive empty Code Mode result.
- Qwen4 compacts above 98,304 context tokens. Other models keep their settings.
- Code Mode only stays the Qwen4 tool profile.
- Hybrid runs, standard tier included, need a frontier plan adversary, a full review and a code-diff adversary. Local slices are limited to three `file:line` entries and one exact `Verify:` command.

## Context
- `pi/node_modules/@earendil-works/pi-agent-core/dist/agent-loop.js`: `tool_execution_start` fires before the `tool_call` hooks, so the guard counts invalid and denied calls and still blocks the third one.
- Pi Code Mode `execute.js`: rejected nested calls appear in `details.calls` with status `error` and emit no `tool_result`.
- Pi 1.8.0 supports `compaction.modelOverrides`; a 163,840-token reserve on a 262,144-token context gives the 98,304 trigger.

## Decisions
### Guard only top-level consecutive repetition
- Context: the request names identical consecutive calls and consecutive empty results.
- Choice: changed input, errors and nonempty results reset the streak; nested calls are not counted.
- Rejected options: cycle detection and nested-call counting.
- Rationale: they go beyond the request and need their own false-positive evidence.
- Consequences: the limits listed under Follow-up State.

### Keep Code Mode only for Qwen4
- Context: five paired tasks, final guard active.
- Choice: no native-tool profile.
- Rejected options: an explicit native invocation for Qwen4.
- Rationale: 5/5 against 5/5, median 4 against 5 model turns. The sample is small.
- Consequences: ADR-0061 and the GLM settings are unchanged.

### Override semver to 7.8.6
- Context: the full check failed on GHSA-rfgr-cjwv-66j6.
- Choice: override the transitive package, keep the Pi 1.8.0 pin.
- Rejected options: a Pi upgrade.
- Rationale: smallest change that clears the audit.
- Consequences: one override to drop when Pi ships the fixed version.

## Accepted Drift
- Original plan/spec: one review cycle.
- Implemented reality: cycle 1 ended blocked on two defects, quiet Bash beside a rejected nested call and Unicode line separators in benchmark JSON. The user opened cycle 2; both are fixed with tests.
- Why accepted: cycle 2 ended clean in its first round.

## Validation Evidence
- `scripts/verify-agentic-infra full`:
  - result: 50/50 on the committed tree.
- `cd pi && bun run test && bun run typecheck`:
  - result: 169 pass, 0 fail; typecheck clean.
- `python3 docs/research/qwen4-pi-tools-benchmark.py --check-isolation`:
  - result: pass. It raised `JSONDecodeError` before the fix.
- Mutation probe:
  - result: unavailable (`sandbox-exec` absent). Two manual threshold edits were rejected by the tests.
- Review, cycle 2 T1, `zai/glm-5.4` for every pass:
  - result: Logic GO, Spec without a high finding, Threat GO WITH NOTES, code-diff adversary GO WITH NOTES.

## Follow-up State
- Remaining risks:
  - Alternating calls, or two empty results then an error, are not stopped.
  - A loop of nested calls inside one script is not stopped, and Pi sets no default script deadline.
  - The streak can carry into a follow-up prompt queued during a run.
  - Quiet Bash that prints only whitespace counts as empty.
  - Legitimate identical polling stops at the third call, and there is no toggle.
- Parking lot:
  - Pin the block of the third call itself with a real-Pi test.
  - State that a bounded fix has no `Execution:` field, and name the hybrid case in the `workflow/plan-archive.md` tier table.
  - Keep the benchmark running when Pi crashes mid-write.
- Superseded docs/specs: none
- Next links: `docs/research/20261216-qwen4-pi-tools.md`, ADR-0052, ADR-0063
