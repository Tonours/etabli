# Implemented: factory reviewer completion tolerance, permissive tier floors, and hook opt-out

## Metadata
- Archived: 2026-12-31
- Source plan: `PLAN.md`
- Source plan SHA-256: `e428f92b955c02b41f0ea1eb5abb5d38b4c262e2a5f428b90b4d2fefa4bcbcf1`
- Status: IMPLEMENTED
- Tier: high-risk; review: cross-family Logic + Threat
- Commit / branch: `fix/factory-reviewer-and-hooks`
- Workflow initiative: none

## Outcome
- `scripts/run-reviewer`: accepts a complete `--report-out` axis report without the trailing `STATUS: complete` line only when `code === 0`, model is proven, `!cut`, no `STATUS:` line appears anywhere (so `STATUS: truncated` stays void), all required axis sections exist with non-empty content/rows, `readFindings()` succeeds, and the final line is a non-interrogative `Verdict:`. Broadens `asksNothing()` for single-paragraph `None:` / `None —` / `None - ` remarks while keeping graded, interrogative, multi-paragraph, table, or bulleted open questions.
- `workflow/runtime/factory-recipe.json`: adds `.agents` to `high-risk` (blocking `.agents/skills` prompt injection into reviewers) and opens `scripts` and `skills` alongside `.claude` in `threat-review`.
- `claude/hooks/no-comments-guard.mjs`: exits 0 with empty stdout when `CLAUDE_DISABLE_NO_COMMENTS_GUARD=1`; behavior unchanged otherwise.

## Decisions
- `workflow/skills/review.md` keeps `STATUS: complete` required in prompts so missing-status acceptance remains a defensive machine-report tolerance.
- Opening `scripts` in `threat-review` enforces a Threat review on every version touching `scripts`; projects whose CI calls sensitive scripts can reserve them via project-level `keep`.
- Explicit `CLAUDE_DISABLE_NO_COMMENTS_GUARD=1` opt-out keeps interactive sessions guarded by default.

## Validation Evidence
- Cross-family Logic + Threat reviews: round 1 blocked (empty sections, `asksNothing` `+` bullets / prose grades, `Verdict: GO?`, tier, smoke env isolation) -> fixed; round 2 blocked (`.agents/skills` threat vector, `STATUS: truncated` bypass, `asksNothing` edge cases, decorated verdicts) -> fixed; final check `GO WITH NOTES` (remaining markdown-wrapped `**STATUS**: truncated` and `critical` word also fixed).
- `node --test tests/run-reviewer.test.mjs tests/factory-recipe.test.mjs`: 47/47 pass.
- `bash tests/claude-hooks-smoke.sh`: `claude hooks smoke test: ok`.
- `scripts/verify-agentic-infra core`: 17/20 pass (only unrelated host/worktree checks `pi-tests`, `pi-typecheck`, `guards-active` fail as on `origin/main`).
- `replay`: unavailable (no recorded escaped-defect replay fixtures reachable on this host for completion-tolerance/`asksNothing`).
