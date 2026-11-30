# Implemented Plan Archives

Canonical convention for implemented plan memory.

## Durable storage exception (ADR-0046)

Only personal `durable/` runs on gromarchy use an `EtabliPlanDoc` in the daemon's
SQLite store as their single active execution artifact. Every file-based plan
instruction maps to that document: the same sections, statuses, READY gate,
review snapshot hashes, checks and handoff evidence apply. The planned
`etabli-durable plan <run>` command prints the document for inspection.

After implementation and validation, retain an immutable final plan snapshot
and its evidence in the store, then end the active plan. Do not create a
`PLAN.md` projection or a `docs/plan/` file, and do not call file-based
`plan-cleanup` commands for these runs. Backup and restore cover the store:
daily local SQLite snapshots, 14 retained. This changes storage only; unfinished
or blocked work never becomes an implemented archive.

Interactive Claude, Codex and Pi runs, including implementation of the durable
adapter itself, continue to use the file convention below.

## Location

Use `docs/plan/`. Store one implemented plan per Markdown file, named:

```text
YYYYMMDD-short-slug.md
```

The singular directory name is intentional.

## When To Archive

Archive a plan if and only if it was implemented and validation ran.

- Do not archive `DRAFT` plans as implemented.
- Do not archive `CHALLENGED` plans as implemented.
- Do not archive abandoned `READY` plans as implemented.
- Do not archive during planning commands.
- Do archive after implementation commands finish the planned work and run focused checks.

`PLAN.md` remains the only execution artifact while work is in progress. Files in `docs/plan/` are post-implementation memory records, not active plans.

## Immutability

An archive is immutable once written: post-archive fixes and late discoveries
go in later commits or a new plan, never rewritten into the archive (prose rule;
`plan-cleanup` does not refuse rewrites).

## When To Discard (unrelated / abandoned)

If root `PLAN.md` does not match the current user request, do not stay blocked.
Discard it and continue (or write a new plan for the new scope):

```bash
scripts/plan-cleanup --discard <reason-slug>
```

- Allowed from any plan status (`DRAFT`, `CHALLENGED`, `READY`, unknown).
- Writes `docs/plan/YYYYMMDD-discarded-<reason-slug>.md` with `Status: DISCARDED`.
- Removes root `PLAN.md` so ordinary work or a fresh plan can proceed.
- Do **not** use `--discard` after a successful implementation — use `--archive` with a validated implemented record instead.
- On resume, execute cleanup alone in the session project cwd. Quoted arguments and `cd <same-cwd> &&` are allowed; pipes, redirects and other chains are not. Retry the narrow form instead of asking for manual deletion. Age alone is not abandonment.

## Stale Plans

A root `PLAN.md` that nobody finished is not harmless: a stale `READY` plan
still authorizes implementation.

`Status: DONE` is **not** a valid status. Finished work is archived, not relabelled.

Surface the state of the current repo's plan:

```bash
scripts/plan-cleanup --status                    # default threshold: 30 days
scripts/plan-cleanup --status --max-age-days 90  # long-running plan
```

It reads only the current repo, never writes, and never deletes. No `PLAN.md` is a
valid state and exits 0. It exits non-zero when any of these hold:

- the plan is older than the threshold (`stale`);
- the status is not a bare `- Status: DRAFT|CHALLENGED|READY` line
  (`gateVisible: false`): an unknown word, a decorated line such as
  `Status: READY — all slices done`, or no `Status:` line at all;
- the date is in the future by more than a day (`futureDated`).

A missing or impossible `Last revised:` date reports `ageDays: null` rather than
guessing an age. Keep the status line bare and put commentary elsewhere.

When it flags a plan, pick one:

- implemented and validated → archive it (`--archive`), then delete the root plan;
- unrelated, superseded, or abandoned → `--discard <reason-slug>`;
- genuinely still active → update `Last revised:`, or raise `--max-age-days`.

Staleness is surfaced, not enforced: nothing blocks on it today.

## Archive Format

Do not raw-copy `PLAN.md` by default. Distill it into a memory-first implementation record.

`scripts/plan-cleanup --archive` checks the `# Implemented:` title, root
`PLAN.md` source, `- Status: IMPLEMENTED` and `- Source plan SHA-256:`
against the hash from `shasum -a 256 PLAN.md` before it checks Tier.
In the opening metadata list, write one line such as
`- Tier: standard; review: single`. Start the field after an LF or CRLF line
ending and keep the capitalization and spacing so ADR-0052's grep can count it.

| Tier | Review actually performed |
| --- | --- |
| small | self |
| bounded-fix | single |
| standard | single or full |
| high-risk | full |

If cleanup refuses the record, correct the archive and retry with the same
root plan. Existing archives keep their recorded wording and exposure.
See `workflow/templates/plan-archive.md` for the complete skeleton.

## What To Omit

- unchecked planning scaffolding;
- obsolete assumptions after they are resolved;
- step-by-step progress logs unless they explain a decision;
- rollback notes that no longer matter after validation;
- chat-only context that cannot be verified from repo state or cited sources.

## Multi-Repo Plans

One piece of work spanning two or more repos still gets **one plan**.

- Exactly one repo is the **owner**: it holds root `PLAN.md` and, later, the single
  archive under its `docs/plan/`.
- Every other repo is a **satellite**: named in the plan, never holding its own root
  plan for the same work.
- The archive is **never duplicated**. One implemented plan, one record, one place.

Picking the owner — the rule, since nothing enforces it:

> The owner is the repo holding the artifact the user asked for. If you are working
> in a repo you believe is a satellite and you find a root `PLAN.md` there, stop and
> reconcile before writing a second one.

Declare the repos in the plan so the information has one home instead of being
spread across prose:

```md
## Repos
- Owner: `<repo-name>` (this repo)
- Satellite: `<repo-name>` — <what changes there>
```

No `## Repos` section means single-repo. No script parses this block; it is written
for the next reader.

- **A satellite remainder is new work.** If the owner archives while satellite work
  is deliberately unfinished, record it in the archive and treat the remainder as a
  *new* task. The former satellite may then open its own single-repo plan; it is no
  longer the same work.

Anything in `scripts/plan-cleanup` reaches a project only after `deploy-workflow`
runs there again — the script is copied per project, not linked. In a project that
has not been redeployed, the written discipline above is the only thing holding.

When one archive summarizes findings from several workflow initiatives, prefix
each such finding with `[initiative:<plan-slug>]`. The archive's `Workflow
initiative` is the default and this inline marker a per-finding override;
duplicate lines from one initiative remain one recurrence.

## Relationship To Agent Memory

Use `docs/plan/` for implemented plan history.

Use `docs/agent-memory/` for reusable lessons that should change future agent behavior across tasks.
