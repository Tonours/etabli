# Implemented: every host runs current etabli main without losing local work

## Metadata
- Archived: 2026-12-09
- Source plan: `PLAN.md` — Every host runs current etabli main without losing local work
- Source plan SHA-256: `110b15fdb6bf97b125fc1760a8b5102160e790381b6ad29a77709f6fc5eb431a`
- Status: IMPLEMENTED
- Tier: high-risk; review: full
- Commit / branch: #162 `f2c993a1`, #163 `24cb3e18`, #164 `9ae81c87`, #165 `3fecec83`, #166 `fb7b3655`
- Workflow initiative: none

## Outcome
- megamarchy, macbook-work, gromarchy, macmini and omarchy run `main` at `fb7b3655` with no tracked change; `scripts/deploy-hosts` prints `ok` for the four remote hosts and `deploy-agent-workflow --check` exits 0 on all five.
- The read-only guard on every host refuses `git -C '' rm log`, closing the hole #161 fixed.
- Local work kept: the hosts' Council prompt fix landed as #162; each host owns its `~/.pi/agent/models.json` (#163) and kept its providers; `deploy-hosts` ignores untracked files (#164); the Artifact tool is allowed (#165) and dropped from each live deny list.
- omarchy left `~/work/etabli-release`: its live links moved to `~/work/etabli`, 69 `.bak` links into it were removed and the worktree was deleted after its backup checked out.
- #166 stops `--check` from reporting a mise-shimmed `pi` as shadowed by the install mise resolves to.

## Decisions
### Host-owned Pi models
- Choice: stop linking `~/.pi/agent/models.json`; `pi/models.json` stays tracked for tests.
- Rejected options: a union file; an overlay.
- Consequences: a new host has no custom providers until its owner adds them.
### Host skill surfaces found at deploy
- Choice: ungoverned skills go `user-invocable-only` (`--fix`); Omarchy's root-owned `omarchy-*` Pi skills become stamped local copies on gromarchy, as on megamarchy; macbook-work lists `ecc@ecc` in its local plugin list.
- Consequences: an Omarchy update that relinks those skills turns the Pi B1 gate red again.
### omarchy fetch over HTTPS
- Choice: omarchy's `origin` fetch URL is `https://github.com/Tonours/etabli.git` (public repo), as on macbook-work; non-interactive SSH there holds no GitHub key.

## Accepted Drift
- Original plan/spec: four PRs; AC-6 assumed `--apply` and `--check` would pass once checkouts were clean.
- Implemented reality: three hosts failed on skill surfaces older than the plan; owner decisions fixed them and a fifth PR (#166) removed a check false positive.
- Why accepted: same goal, each fix owner-approved and verified on the host.

## Validation Evidence
- Slice 0 backups at `~/etabli-local-backup/20261209` on each host; every non-empty patch reverse-applied.
- Per PR: red-first test where behavior changed; focused smokes green; `scripts/verify-agentic-infra full` 51/51 per branch (timing-budget checks reran alone after a parallel pass at load ~10); CI green (two reruns of one flaky durable test).
- Final probe per host: HEAD `fb7b3655`, guard deny, models.json regular and equal to its backup, Artifact proof, `--check` exit 0.

## Review
- Plan adversary: same-family fresh context by owner instruction; CHALLENGED (2 high, 4 medium, 4 low, folded), then READY (6 new findings folded).
- Code review: one fresh same-family `reviewer` per PR: #162 GO; #163, #164, #165, #166 GO WITH NOTES (one low fixed: README count).
- Code-diff adversary on #164: one high, unproven, refuted to low (untracked files in linked directories go live, as with a manual deploy); help text fixed.

## Follow-up State
- Remaining risks: cross-family plan and code review were replaced by same-family passes (owner choice); ADR-0054's review rule now puts the whole Claude deny list up for deletion, an owner decision.
- Parking lot: flaky durable test "a slow active request reaches its budget before the waiter starts" (10 s budget); stamped `omarchy-*` Pi copies undone by Omarchy updates; older dangling links on omarchy; the guard accepts `cat /proc/self/environ`.
- Next links: Durable decision (review 2027-01-18), Codex guards through hooks.
