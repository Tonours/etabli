# Workflow Spec

Claude, Codex and Pi follow this map on conflict. Choose the smallest route matching request and live state, first row wins. Load only the active procedure at its trigger. Reuse unchanged sections.

## Routing rules

| Trigger | Route | Artifact | Stop |
| --- | --- | --- | --- |
| Adversarial plan review unless read-only | `adversary` | updated `PLAN.md` | `READY`, `CHALLENGED`, or blocker |
| Review (diff, PR, plan) or read-only adversary | `review` | findings only | `GO`, `GO WITH NOTES`, or `BLOCK` |
| Implement a task covered by `READY PLAN.md` | `implement` | code/docs + archive | validated archive and root `PLAN.md` deleted |
| "plan puis implémente", autonomous `plan-loop`, end-to-end ("A to Z") project, Linear ticket implementation, or self-improvement from run evidence | `plan-implement` | `PLAN.md` then code/docs | validated archive and root `PLAN.md` deleted, or explicit no-op/blocker |
| Broad task, unclear implementation or explicit plan | `plan-loop` | `PLAN.md` | `READY` or `CHALLENGED` |
| Question, explanation, diagnosis, compare, verify or retest a claim, or forensics | `answer` | none | answer delivered; no `PLAN.md` |
| Ordinary coding without root `PLAN.md` (bounded fix below) | `answer` | code/docs | edit complete |

On explicit command: `/pr-council-review`, and in work scope `/linear-ticket-create`. Linear needs Linear MCP or stops with `LINEAR_MCP_UNAVAILABLE` (see `docs/mcp-strategy.md` for the gap and the ticket contract for draft-only requests).

Planned
work runs its tier's sequence. Standard single uses one cross-family review.
Standard hybrid requires the frontier plan adversary, full review and
code-diff adversary. A bounded fix needs no plan but a failing
reproducer, focused checks and one fresh-context review. A review-only request
returns findings and stops; host-restricted effects follow § Human checkpoints.

Without a plan-route match, non-semantic editorial edits on any repo
surface take `answer`, self-review and core checks. For exclusions and other tiers see `workflow/skills/implementation-loop.md` § Risk tiers. In-flight delta escalation follows `workflow/skills/review-rounds.md`. `small` and `bounded-fix` tasks (exploration, framed fixes, tests, mechanical refactors) may run on `qwen4-local` in Pi with SOTA advisory escalation per `workflow/skills/orchestration.md` and fresh-context SOTA review for `bounded-fix`.

Choose the narrowest matching exposed project skill, otherwise local sources. No per-prompt injection.

## Statuses

`DRAFT` is incomplete. `CHALLENGED` has blockers or an unclear contract. Before READY, edit only root `PLAN.md`. Verify coverage and status in the actual plan. Runtime write guards remain authoritative (ADR-0036).

## Minimal READY gate

Require a goal, bounded scope, concrete steps, risky files/areas, checks, route, role, stop condition, evidence and known risks (or none). Separate facts from assumptions, cite the source, observed state and disposition for each material spec/code gap (inline or in the full plan trace), and resolve blocking questions. Use Markdown or explicit `command:` lines for semantic evidence. Active raw HTML is invalid. Log the reason for changing READY checks or acceptance criteria.

## Rules (map)

- Read code before planning or editing. On cwd failure retry from `/` with an explicit shell. Name scope before broad research, pattern work or fresh review. For source implications decide `change`, `no change` or `blocked` against the local contract before editing.
- Plan with `workflow/skills/plan-loop.md`. One owner holds the sole root `PLAN.md` and archive across repos. For staleness, discard and archives see `workflow/plan-archive.md`. Age alone is insufficient for discard. Branch-mutating runs use `workflow/skills/worktree-isolation.md`.
- Implement via `workflow/skills/implementation-loop.md`. Read Risk tiers, Standing rules and Completion Evidence first, then applicable steps before each phase. Autonomous plans require validation,
  their tier's review evidence (adversary at high-risk and standard hybrid), implemented-plan archive under `docs/plan/`, and
  root plan cleanup. Record checks in Checks and review model, plan SHA-256 at dispatch and verdict in Review
  Changes; current handoff in Notes / Handoff follows
  `workflow/skills/implementation-loop.md` § Standing rules.
- Review: Logic hunter then Spec hunter (standard single: one cross-family Logic hunter, Spec in the parent), plus the Threat hunter on access,
  trust-boundary or public-API changes. Use `workflow/skills/review.md` and `workflow/review-rubric.md`. Autonomous final review requires fresh context. Runtime GO requires a filled deciding-code table. On findings, re-review or post-review CI commits use `workflow/skills/review-rounds.md`. For a defect escaping GO fill `workflow/templates/escaped-defect.md`.
- For investigation follow `workflow/skills/investigation.md`; distinguish integrity, observed execution, proxy evidence and blocked surfaces. Report through `workflow/answer-quality.md`.
- For orchestration use `workflow/skills/orchestration.md`. Bound loops by measurable outcome and iterations or time. Tokens are telemetry. Respect payload and billing limits. Two failures of the same fix hypothesis or three identical red checks without a new diff trigger one read-only SOTA advisory when `Execution: hybrid` and its cap remains, otherwise mean `blocked`: record eliminated hypotheses in the Decision Log.
- Before changing a device or server, name target, control path, post-check and rollback. Scouts and reviewers stay read-only.
- Write regression tests for behavior changes; reproduce bug fixes with a failing test first. Validate contracts by smoke or inspection. Mechanical failures name their remediation. Keep instruction files as maps (`workflow/skill-design.md`). Review recurring findings before adoption; at the third occurrence encode a project-native check. Reviewers flag correctness or requirement gaps. Finish started migrations or hand them off in the plan. Keep a single shared harness tree.

## Human checkpoints

No approval pauses for in-scope deletion, production, billing, history rewrites, pushes or external writes (ADR-0032). Pause only for a host gate or input only the user can supply. Never print or commit secrets. A host that gates effects takes precedence. Under Fleet (`FLEET_SESSION_ID` set) push only the run's branch, open its PR and ask the host for other effects.
