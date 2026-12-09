# Implemented: read-only agents accept print-only reads and name the tools they have

## Metadata
- Archived: 2026-12-09
- Source plan: `PLAN.md` — Read-only agents stop losing calls to refusals of harmless reads
- Source plan SHA-256: `46aa51a1e97525dbac932c4e00d260d2585a15ae2f7debaa0b4424ae226a61c6`
- Status: IMPLEMENTED
- Tier: high-risk; review: full
- Commit / branch: `76eb8336`, `23ddbb40`, `6c7d09a9` (fix/reviewer-guard-refusals)
- Workflow initiative: none

## Outcome
- The parser keeps empty quoted words, so `git -C '' rm log` (which deleted a file through the guard at `55c90764`) is refused.
- `workflow/runtime/read-only-bash.mjs` accepts `sed -n N[,M]p` with literal operands that do not start with `-`, the words `2>&1` and `2>/dev/null` after a segment's command word, and `sort` reading stdin with argument-free flags; it refuses any blank other than space, tab and newline.
- `claude/hooks/read-only-agent-guard.mjs` reads `rtk proxy|bypass <cmd>` at command start as `<cmd>` without the `git fetch` exception; the legacy `rtk git|gh|ls|wc` rewrite spans spaces and tabs only.
- The refusal reason names `Read`, `rg or grep` and `sed -n N,Mp` instead of the unavailable `Grep` and `Glob`.
- The batch-reads nudge reuses the module for `sed` and strips `rtk proxy|bypass` as the hook does; Durable's pre-READY root run gains the same forms.
- ADR-0056 records the decision and the owner-accepted `sort` spill risk.

## Decisions
### Keep `sort`
- Choice: accept `sort` reading stdin in any segment.
- Rejected options: refuse `sort`; set `TMPDIR` from the guard (it cannot).
- Consequences: spill files of a large input land in the inherited `TMPDIR`, outside every checkout; accepted risk.
### rtk wrappers only at command start
- Choice: `rtk proxy|bypass` at index 0, decided as the wrapped command without the fetch exception; the `ab88bc72` shapes stay refused.
- Rationale: rtk 1.2.x execs argv without a shell, verified on three hosts, also for its git and grep handlers.

## Accepted Drift
- Original plan/spec: AC-8 listed the nudge's counted forms without `rtk proxy|bypass`.
- Implemented reality: the nudge strips those words too (Logic hunter finding).
- Why accepted: the forms this change allows keep counting as lone reads; reminder frequency only.

## Validation Evidence
- `bash tests/claude-hooks-smoke.sh`: ok; red first per slice; no existing line removed.
- `node --test tests/batch-reads-nudge.test.mjs`: 19 pass.
- Durable guards, workflow and subagents suites: 28 pass, 238 expects; `bun run typecheck` exit 0.
- Gain replay through both real guards (baseline `55c90764`, candidate): gromarchy 943 of 1,286 refusals lifted (73.3 %), macbook-work 837 of 1,226 (68.3 %), megamarchy 72 of 109 (66.1 %), failures 0.
- Mutation: probe unavailable (no `sandbox-exec` on Linux); 20 manual mutants killed, the one first survivor killed by `uniq a ''`.
- `scripts/verify-agentic-infra full`: 51 of 51 pass after #160 fixed two smokes that found Omarchy's `/usr/bin/pi`; the host was repaired first (two `hyperframes` skills stamped, the #154 nudge hook linked and wired).

## Review
- Logic, Spec and Threat Pi hunters (`zai/glm-5.4`): GO WITH NOTES; two low findings fixed, one rejected, three Threat findings refuted by attack tests on three hosts.
- Code-diff adversary: `gpt-6.2-sol` unavailable (auth); `gpt-6-astra` twice No findings with BLOCK for self-declared incomplete coverage; owner accepted that result as residual risk. Same-family Claude adversary: No findings; its 55-probe matrix replayed through the branch hook, all within the no-write contract.
- Escaped-defect replay: unavailable (the one reachable case would run through the deployed guard at `55c90764`).

## Follow-up State
- Remaining risks: the `astra` adversary did not build bypasses; A4 (BSD `sed`, zsh on macOS) untested; hosts keep the old guard, and the `git -C ''` hole, until each converges.
- Parking lot: the guard accepts `cat /proc/self/environ` while it refuses `jq -n $ENV`; `~/.pi/agent/models.json` drift on megamarchy.
- Next links: machine convergence, Durable decision (review 2027-01-18), Codex guards through hooks.
