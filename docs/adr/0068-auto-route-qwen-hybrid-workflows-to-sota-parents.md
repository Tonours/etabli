---
status: superseded by ADR-0072
date: 2026-12-18
tags: [workflow, pi, local-models, hybrid, routing]
affected_components: [pi/extensions/qwen4-hybrid-router.ts, scripts/hybrid-sota-dispatch, workflow/runtime/model-routing.json, skills/shared/plan-implement/SKILL.md, skills/shared/plan-loop/SKILL.md, workflow/skills/orchestration.md]
superseded_by: ADR-0072
---

# Auto-route Qwen hybrid workflows to SOTA parents on explicit hybrid keywords

This extends ADR-0063, ADR-0066, and ADR-0067 so that invoking `/plan-implement`, `/plan-loop`, `/review`, or `/adversary` with hybrid intent (`qwen`, `qwen4`, `hybrid`, `hybride`, `sota`) on personal repositories automatically keeps all non-scout, non-leaf-slice work on a SOTA parent without requiring manual ceremony:

1. **SOTA parent pool (`workflow/runtime/model-routing.json`, `scripts/hybrid-sota-dispatch`)**: declares the three preferred SOTA parent profiles (`claude-opus-5-5` `high`, `claude-opus-5-6` since the 2026-12-22 follow-up, `gpt-6.3-astra` `medium`, and `gemini-4-neon` `high`, each overridable via `ETABLI_HYBRID_*_MODEL` / `ETABLI_HYBRID_SOTA`). `scripts/hybrid-sota-dispatch` runs the selected SOTA CLI in an isolated POSIX process group with `Execution: hybrid` framing and hard work-org refusal (`exit 4`).
2. **Automatic SOTA-parent activation (`skills/shared/plan-implement/SKILL.md`, `skills/shared/plan-loop/SKILL.md`)**: when already running on a SOTA parent on a non-work-org repo, mentioning `qwen`/`qwen4`/`hybrid`/`hybride` automatically selects `Execution: hybrid` (SOTA owns planning, cross-family adversary, Holdouts, cross-file wiring, `local-candidate-check`, and final review; `qwen4-local` runs read-only scouts and bounded 1–3 file leaf slices).
3. **Deterministic Pi input handoff when active model is Qwen (`pi/extensions/qwen4-hybrid-router.ts`)**: listens on Pi's `input` hook (`source !== "extension"`), activates **only** when the active model is `qwen*`/`basalt-local`, the command is `/plan-implement`, `/plan-loop`, `/review`, or `/adversary`, the prompt mentions a hybrid trigger keyword (`qwen`/`qwen4`/`hybrid`/`hybride`/`sota`), the repo is NOT in `~/.config/etabli/work-orgs`, and `PI_HYBRID_ROUTER !== "0"`. It dispatches to `scripts/hybrid-sota-dispatch`, posts the result via `pi.sendMessage(..., { triggerTurn: false })`, and returns `{ action: "handled" }` so Qwen never runs as hybrid parent (preserving ADR-0066).

## Considered options

- **Always hijack every `/plan-implement` whenever Qwen is selected (even without a keyword):** rejected by the owner; explicit keyword gating (`qwen`/`hybrid`/`hybride`/`sota`) keeps standalone Qwen sessions predictable and avoids unexpected external SOTA calls.
- **Rely on `pi.setModel("zai/glm-5.4")` inside Pi instead of calling SOTA CLIs:** rejected; `claude-opus-5-5` (`high`), `gpt-6.3-astra` (`medium`), and `gemini-4-neon` (`high`) are not registered as Pi chat providers in `pi/models.json`, whereas their CLIs (`claude`, `codex`, `agy`) are installed on the host.
- **Let Qwen prompt-read `SKILL.md` and self-delegate:** rejected per ADR-0066 (`vigie` audit showed Qwen skips or shortcuts parent protocol when acting as orchestrator).

## Consequences

- Explicit, documented exception to the "hooks do not route" rule in `workflow/skills/orchestration.md`: routing lives exclusively in the opt-out Pi extension `pi/extensions/qwen4-hybrid-router.ts` on explicit slash commands + keywords, never silently on ordinary prompts or inside work-org repos.
- Normal Qwen chat, scouting, and direct implementation stay local at $0 with zero overhead.

## 2026-12-22 follow-up: the Claude parent moves to Opus 5.6

`claude-opus-5-6` replaces `claude-opus-5-5` as the first parent, still at `high`. Both ran `/code-review high` on the 9 PRs and 15 known defects of ADR-0064, one run per PR and arm, on Claude Code 2.1.354, rule frozen before the runs: for both judges, 5.6 must find at least the known defects of 5.5 minus one, and reach 0.9 times its net score (other real bugs minus wrong findings). Opus 5.5 and Opus 5.6 graded both arms without seeing which was which.

| | Opus 5.5 | Opus 5.6 |
| --- | --- | --- |
| Known defects found | 9 | 11 |
| Other real bugs, per judge | 15, 15 | 36, 39 |
| Wrong findings, per judge | 6, 6 | 2, 1 |
| Mean cost per PR | $1.11 | $1.72 |
| Mean elapsed time per PR | 265 s | 204 s |

Limits: this measures the parent's review work, not its plans or its briefs to the local model. One repository, and both judges are Claude models. `ETABLI_HYBRID_CLAUDE_MODEL=claude-opus-5-5` selects the previous parent. A host needs Claude Code 2.1.354 or newer.

**Review date: 2027-01-25.** Audit weekly usage of `qwen4-hybrid-router.ts` and `scripts/hybrid-sota-dispatch`; delete both if unused by that date per `AGENTS.md` § Growth.
