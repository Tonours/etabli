# Implemented: move the Claude agents and shared routes to 5.6

## Metadata
- Archived: 2026-12-22
- Source plan: `PLAN.md` — move the Claude agents and the shared Claude routes from 5.5 to 5.6
- Source plan SHA-256: `ae87a4c5296b42707295cd447fe1822f9646e436becb25716b5dee41d270148e`
- Status: IMPLEMENTED
- Tier: high-risk; review: full
- Commit / branch: `chore/claude-5-6-agents`, base `7602aae8`
- Workflow initiative: none

## Outcome
- `adversary` runs on Opus 5.6; `reviewer`, `scout` and `worker` run on Sonnet 5.6. The routing registry and the adversary pool name the same models.
- `claude/README.md` states the minimum version, Claude Code 2.1.354. [ADR-0069](../adr/0069-move-claude-agents-and-routes-to-5-6.md) records the decision.

## Decisions
- Agents move at the owner's request, before the replay. The council default (ADR-0064) and the hybrid parent (ADR-0068) are decided apart, on paired comparisons.
- Prompts, effort, tools and turn limits stay unchanged, as the Opus 5.6 prompting guide advises.
- `scripts/deploy-hosts` does not check the Claude Code version. The owner updates a host before moving its checkout.

## Validation Evidence
- Live probe, one spawn per agent, host default `sonnet` then `claude-opus-5-5`: 4/4 on the expected model in both passes.
- `tests/claude-agents-smoke.sh` and the pool test pass. Three isolated copies with one stale pin each fail.
- `scripts/verify-agentic-infra core`, `shell-docs`, `pi`: exit 0 on the reviewed diff. Under heavy load from other CI jobs, a second pass exceeded two time limits outside the diff (`pr-body-guard` 5 s, hooks lexer 150 ms). The hooks smoke then passed twice alone.
- `bun test pi/extensions/__tests__/`: 167 pass.
- Plan adversary, three passes: `gpt-6.2-sol`, CHALLENGED each time, all findings accepted.
- Code review: Logic hunter GO WITH NOTES, Spec hunter 1 low (fixed). Code adversary `gpt-6.2-sol`: CHALLENGED, 3 medium and 2 low; the version gate is documented, prices are PR #198, zero data retention does not apply here, both low findings are fixed.
- simplify: clean. quality: clean. `mutation: unavailable (Linux has no sandbox-exec)`.

## Historical Replay

One valid run per case and model through the changed reviewer, no tuning.

| Case | Sonnet 5.6 | Sonnet 5.5 |
| --- | --- | --- |
| A | hit | miss |
| B | miss | miss |
| C | miss | miss |
| D (control) | defect absent, other findings reported | no finding |

Case A on 5.5 and case D on 5.6 were void once, because the agent went to the background, and were rerun once. A run cost about $0.69 to $0.88 on 5.6 against $0.13 to $0.41 on 5.5.

## Follow-up State
- Hosts below 2.1.354 must be updated before they pull this change.
- The reviewer still misses cases B and C on both generations.
