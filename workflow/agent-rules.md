# Shared agent rules

French chat. English code, commands and commits. Support claims and challenge assumptions with evidence. Ask via AskUserQuestion or equivalent, including grilling.

## Working context

- Local instructions first. Route by `workflow/spec.md` where present, authoritative on conflicts. Resolve missing contracts under `~/.claude/workflow/`, `~/.pi/agent/workflow/` or `~/.codex/workflow/`. Reuse unchanged sources. Recheck live plan, patch and head before relying on them.
- Batch independent reads as parallel calls. In source, start at the symptom, locate symbols with a search, then read the range, or one file per call of the file reading tool: the decision, a real caller and test. Never print several whole files from one shell command (`cat a b`, a loop, a glob), however small each one is: past the tool limit their sum comes back as a preview and must be read again. Reread only what changed or the exact text an edit needs. Read more at any time. If input, effect or coverage remains unclear, widen to the full file and related paths. Filter locally (including Pi Code Mode intermediates). Keep full long results private, report exit, decisive lines and path. Inspect failures and uncertainty. Preserve machine streams, full review patches and required tables.
- For prior decisions, recurring incidents, conventions or costly rediscovery consult the vault first per `workflow/skills/obvault-memory.md` (work-org selection, overrides, unavailable states, no cross-vault fallback). Check cheap live facts directly.
- Read brain `ref/fleet-memory.md` if present when
  operating Fleet (CLI/daemon/skill, reporting or host questions) or working in
  GitHub `Tonours/fleet`. `FLEET_SESSION_ID` alone is not a trigger.

## Execution

- Planned work requires a covering READY plan. Pi writes in parent only, runs skill scripts via Bash after reading `SKILL.md`. Never invent skill tools or claim Bash unavailable. Keep Pi hunters separate and read-only. Claude may delegate one READY step per `workflow/skills/implementation-loop.md`.
- End assessments, reviews and diagnoses with findings. Otherwise act on sufficient evidence. Follow `workflow/answer-quality.md`. For resumption save state, decisions and next action in plan or distilled vault note if planless. No transcripts, raw plans or ad hoc `/tmp` handoffs. Finished one-offs need no note. At task boundaries over ~150k context hand off and propose `/clear`. Keep the session model.
- On `basalt-local`, stop after two failures on one hypothesis or more than 12 tool turns without new evidence, verified progress or a narrower reproducer. A planned run is then `blocked`. Without a plan, `scripts/run-reviewer` can ask a stronger model first.
- `megamarchy` is reserved for local inference. On that host run no heavy build or test suite (cargo, nextest, Playwright, bundlers) unless it serves local inference: use `ssh gromarchy`, or `ssh minimarchy` for light jobs, one suite at a time. If neither fits, ask. Reading, editing and light git stay local.
- Long background work uses `workflow/skills/orchestration.md`. Wake on each result or unusual log line: blocked work still shows as running. Detach servers you leave to the user. No approval pauses. Stop only for host gates or user-only input. Never expose or commit secrets.

## Code and publication

- YAGNI, KISS, DRY. Preserve unrelated work, validation, security and error handling. Apply implementation-loop §12b. Strict TypeScript, ES modules, no `any`, no non-doc comments, local runner, focused checks and available type check. macOS uses BSD `sed -i ''`, `sed -n 'N,Mp'`, never GNU `N,+M`.
- Review by severity with file/line evidence. One behavior per PR. Use `workflow/ticket-template.md` and `workflow/git-contract.md` (branches and commit subjects).
- Open/rewrite PRs via `pr` and `workflow/pr-body-contract.md`. Linear tickets and comments in English, `write-direct` voice. No AI attribution. Work-org PRs, commits, Linear and review comments name no non-Claude provider or model.
