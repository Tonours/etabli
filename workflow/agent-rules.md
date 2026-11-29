# Shared agent rules

French chat, English code, commands and commits. Ground claims in evidence and challenge weak assumptions with facts.
Ask user questions through AskUserQuestion or the harness equivalent, including grilling.

## Working context

- Use local project instructions first. Where `workflow/spec.md` exists, it selects the route and wins on conflict. Read the chosen procedure and sources relevant to the task. Reuse an unchanged source already in context. Verify live state at decisions that depend on it, especially the plan, patch or reviewed head.
- Resolve missing workflow files under the active harness home (`~/.claude/workflow/`, `~/.pi/agent/workflow/` or `~/.codex/workflow/`).
- Batch independent reads. For long commands, retain the full result privately and return the exit status, decisive lines and artifact path. Inspect more on failure or uncertainty. Preserve machine-consumed streams and required review tables.
- For prior decisions, recurring incidents, conventions or costly rediscovery, consult the selected vault first via `workflow/skills/obvault-memory.md`. Verify cheap live facts directly. The GitHub work-org list selects brain or obvault, subject to that contract's override and unavailable states. No cross-vault fallback.
- Read brain `ref/fleet-memory.md` when
  operating Fleet (CLI/daemon/skill, reporting or host questions) or working in
  GitHub `Tonours/fleet`. `FLEET_SESSION_ID` alone is not a trigger. Skip when brain is absent.

## Execution

- Implement planned work only from the covering READY plan. Pi keeps writes in the parent and runs skill scripts via Bash after reading `SKILL.md`. Never invent skill-named tools or claim Bash is unavailable. Read-only Pi hunters are separate. Claude may delegate one READY step to a worker per `workflow/skills/implementation-loop.md`.
- End assessments, reviews and diagnoses with findings. Otherwise act on sufficient evidence. Follow `workflow/answer-quality.md`. For work to resume, hand off state, decisions and next action in the plan or, without a plan, a distilled vault note. Finished one-off answers need no note. Never hand off a transcript, raw plan or ad hoc `/tmp` file. At a task boundary over ~150k context, hand off and propose `/clear`. Keep the session's model.
- For long background steps use `workflow/skills/orchestration.md`. No approval pauses. Stop only for host gates or user-only input. Never expose or commit secrets.

## Code and publication

- Apply YAGNI, KISS and DRY. Preserve unrelated changes. Use the simplification ladder in implementation-loop §12b and keep validation, security and error handling. Use strict TypeScript, ES modules, no `any`, the local runner, focused checks and an available type check. On macOS use BSD `sed -i ''` and `sed -n 'N,Mp'`. GNU `N,+M` ranges fail.
- Report review findings by severity with file/line evidence. One behavior per PR. Use `workflow/ticket-template.md` for tickets and `workflow/git-contract.md` for branches and commit subjects.
- Open or rewrite PRs with the `pr` skill and `workflow/pr-body-contract.md`. Keep Linear tickets and comments in English in the `write-direct` voice. No AI attribution. Work-org PRs, commits, Linear and review comments name no non-Claude provider or model.
