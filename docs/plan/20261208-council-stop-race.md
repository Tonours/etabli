# Implemented: the council stops phase B as whole process groups

## Metadata

- Archived: 2026-12-08
- Source plan: `PLAN.md`
- Source plan SHA-256: `ad6e3eb891745e0c2dc85a2e147db8485c366514b379e17033c5d29cbdddaffe`
- Status: IMPLEMENTED
- Tier: standard; review: single
- Commit / branch: `fix/council-stop-race` (issue #157)
- Workflow initiative: none

## Outcome

- `kill_tree` in `claude/scopes/work/scripts/pr-council-review/lib.sh` now
  collects the whole pid tree (`pid_tree`, recursive `pgrep -P`) before any
  signal, then signals each member parent first: its whole group when it leads
  one, else the pid alone.
- An early council exit stops the validator session and its `phase-a-wait.sh`
  in one group kill. No `phase-a-wait.sh` orphan survives a run.
- `tests/pr-review-flow-smoke.sh` passes its phase B stop checks under load.

## Context

- `lib.sh` `run_with_timeout` starts each session as its own group leader; the
  fake session's `phase-a-wait.sh` and its `sleep` share that group.
- The base `kill_tree` signalled children first and the parent last, one pid at
  a time. The session outlived its wait command and wrote
  `validator-prompt.txt`, and a wait forked after the `pgrep -P` listing kept
  the session's group with ppid 1 for up to 450 s, failing later `pgrep -f`
  checks (`surviving-wait`).
- Base reproduction on a focused harness of the two stop cases: 4 of 8 runs
  failed, all `surviving-wait`.

## Decisions

### Tree first, then group kill parent first

- Context: same-group processes forked after the listing escaped; a parent
  killed before its children let them be reparented out of reach.
- Choice: list the whole tree before signalling; signal `-pid` when the member
  leads a group, `pid` otherwise.
- Rejected options: kill the parent's group then recurse per level (round-0
  code) — a grandchild in its own group under a same-group intermediate is
  reparented to 1 once the intermediate dies, and `pgrep -P` no longer sees
  it (review round 1). Longer sleeps or retries in the test — ruled out by the
  issue.
- Rationale: the group kill reaches late same-group forks; the collected tree
  reaches descendants in other groups.
- Consequences: a non-leader member makes `kill -- -pid` fail with ESRCH and
  falls back to `kill pid`, so the caller's own group is never signalled.

### Stop cases wait for the validator to start

- Context: with the `kill_tree` fix alone, 3 of 10 loaded harness runs failed
  only on `called "claude VALIDATOR"`: phase A failed and run.sh stopped phase
  B before the fake session logged its call.
- Choice: the two stop cases set the existing `FAKE_CODEX_WAIT_VALIDATOR=1`,
  which holds the fake codex until `validator-started` exists (the overlap case
  already uses it).
- Rejected options: changing the `validator_stopped` assertions.
- Rationale: it makes the test's precondition "the validator started with phase
  A" hold; it is an event wait, and on its 5 s cap the unchanged assertion still
  fails.
- Consequences: neither change alone is enough (fixture alone: 1 of 12 loaded
  runs failed on `surviving-wait`).

## Accepted Drift

- Original plan/spec: scope limited to `kill_tree` and a signals smoke case.
- Implemented reality: the two flow smoke stop cases also set the fixture
  switch; assertions unchanged.
- Why accepted: the remaining loaded failure was a test precondition race,
  measured after the `kill_tree` fix.

## Validation Evidence

- Focused harness, final code: idle 0 of 10 failed, load (`yes` × ncpu) 0 of
  10 failed, 0 orphans after all 20 runs.
- `bash tests/pr-review-flow-smoke.sh`, final code, 10 consecutive runs under a
  420 s cap:
  - result: idle 5 of 5 ok (158-195 s), load 5 of 5 ok (319-423 s), 0 orphans.
  - One earlier full run on the round-0 code stalled in the overlap case and
    was stopped by hand; not reproduced in the next 11 full runs, no process
    dump captured.
- `bash tests/pr-review-signals-smoke.sh`: ok. The new `kill_tree` case fails on
  the base code, on the round-0 code and on a mutant without the group kill.
- Mutation probe: unavailable (exits 2, no write sandbox on this macOS); manual
  mutants above. Parent-first ordering alone is a timing property covered by
  the loops, not by a deterministic test.
- Review: round 1, fresh Claude `reviewer` (same-family, Logic) → NO-GO on the
  missed regrouped grandchild, fixed; round 2 → GO. Kept: the bounded fake
  codex wait and the signals case's `sleep 1` settle, both sibling conventions.
- `scripts/verify-agentic-infra shell-docs`: see the PR.

## Follow-up State

- Remaining risks: a descendant that changes group after the listing and
  ignores TERM can still escape, as on the base.
- Parking lot: none.
- Superseded docs/specs: none.
- Next links: issue #157.
