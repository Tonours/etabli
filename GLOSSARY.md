# Etabli

Agent harness: shared workflow contracts, adapted for Pi, Claude and Codex.

## Language

**Route**:
A row of the routing table in `workflow/spec.md`: one trigger, one artifact and one stop condition.
_Avoid_: workflow, mode

**Explicit command**:
A skill or command invoked by name, never chosen from the routing table.
_Avoid_: opt-in, secondary route

**Scope**:
The deployment partition (shared, work, personal) that decides which surfaces receive a skill.
_Avoid_: profile, environment

**Shelf**:
Skills tracked in git but never deployed (`extras/`); promote one by moving it.
_Avoid_: opt-in, vendor, archive

**Surface**:
A location where a runtime loads skills (`~/.pi/agent/skills`, `~/.claude/skills`).
_Avoid_: target, destination

**Retired surface**:
A surface etabli no longer manages (ADR-0031); its stale links are left in place, never cleaned up.
_Avoid_: legacy surface, old surface

**Review round**:
One pass of the tier's reviewers over a change (`workflow/skills/review-rounds.md`). A change gets two at most, whatever its tier. Then it ships with its open findings listed, or stops on a defect it names.
_Avoid_: tour, T1, D1, review loop, retry

**Deciding code**:
The code that decides a runtime behavior the diff touches, opened by the Logic hunter and recorded as one `file:line` row (`workflow/review-rubric.md`).
_Avoid_: relevant code, context

**Standard review**:
The single fresh-context review of a standard run: one Logic hunter on another model family, Spec in the parent; a labeled `same-family` pass only when every eligible route is technically unavailable, recorded as `cross_model: unavailable (<category>)` (`workflow/skills/review.md`).
_Avoid_: light review, second opinion

**Daily Pi**:
The Pi review path where the Logic hunter is the only child and the parent runs the Spec pass itself (`workflow/skills/review.md`).
_Avoid_: light review, quick review

**Entry chain**:
The files an agent reads before routing (`AGENTS.md`, `workflow/spec.md`, `workflow/agent-rules.md`), capped by ADR-0042; `workflow/skills/` loads per route and stays outside it.
_Avoid_: hot context, hot chain

**PR council**:
The explicit `/pr-council-review` command, which runs Claude Code's built-in code review on one pinned PR. The name predates ADR-0064; no council is left.
_Avoid_: council (alone), review council
