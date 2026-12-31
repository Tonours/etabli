# Implementation Loop Contract

Select the route in `workflow/spec.md` first, then the tier below. Apply only that tier's journey. An existing DRAFT or CHALLENGED plan blocks implementation.

## Risk tiers

Record `tier: small|bounded-fix|standard|high-risk` before step 0; upgrade when needed,
never downgrade mid-run.

- **small** — docs-only, config-only, or a bounded single-surface edit with no
  runtime behavior change, outside contractual and AGENTS high-risk surfaces.
  Also includes non-semantic editorial text on contractual paths: wording,
  links, examples, comments or test failure messages. Exclude AGENTS high-risk
  surfaces, directives, prompt/heredoc strings, smoke-pinned contract text,
  executable/assertion logic, routes, gates, obligations, schemas and locks.
  Verified generated `skills-lock.json` hashes may follow editorial skill text;
  other lock changes are excluded. Runs **outside the plan gate**: scoped recon
  (0), implement (8), applicable product-flow check (11), focused checks (12),
  combined simplify/quality (12b+12c), report (17). Self-review replaces hunters
  and adversary passes (accepted risk: no external feedback). No plan or READY
  gate unless requested. A contractual path alone does not upgrade editorial text.
- **standard** (default) — runtime code change on a known surface. Plan and
  READY gate kept, no plan adversary (step 5 is high-risk only); steps 13 and
  13b become one review per `workflow/skills/review.md` § Standard review (no
  code-diff adversary, `spec: parent`, labeled `same-family` fallback). Re-review:
  `workflow/skills/review-rounds.md`.
  Removing a surface that no run uses is standard too, with the lines that only
  named, linked, locked or tested it; the plan cites the evidence. A guard keeps
  its own tier, and so does a change to what a remaining deploy or sync does.
- **bounded fix** — a standard variant: a reproducible defect fixed on one
  known surface that is not a contract, guard, installer/deploy script,
  settings sync, migration, or high-risk surface. No plan file, no plan
  adversary, no READY gate. Journey: recon (0), a failing reproducer plus a
  valid and an invalid neighbor (8), focused checks and on macOS the mutation probe (12),
  simplify (12b), quality (12c), then exactly one fresh-context independent
  review of the cumulative diff in place of steps 13 and 13b: by default a
  fresh Claude `reviewer` subagent (a read-only Pi hunter on Pi),
  cross-family preferred when a route is available, a same-family review
  labeled `same-family` in the report; then report (17). Evidence the sequence
  records in `PLAN.md` goes in the final report. Re-review follows
  `workflow/skills/review-rounds.md`. Any high finding, a fix
  that leaves its surface, or one that touches a contract upgrades to
  standard with a plan.
- **high-risk** — kernel guards, installer/deploy scripts, security, multi-surface contract changes, or a third
  recurrence of the same failure. Full sequence, cross-model adversary
  mandatory (13b), both hunters mandatory (13).

## Standing rules

`workflow/spec.md` § Rules governs every step and wins on conflict.

- Phase changes load the active route; prior procedures, decisions and tasks are
  evidence, not active work. User authority, safety gates and open findings persist.
  Keep review context isolation (`workflow/skills/review.md`).
- A session handoff goes in `PLAN.md` § Notes / Handoff: goal/phase, branch/SHA,
  proved checks, open findings, evidence paths, next action and do-not-redo.
  Replace stale state, never paste a transcript. Finish or hand off a started migration.
- Keep the handoff within 400 words, including owner decisions/constraints,
  acceptance criteria and all open safety findings. Link full reports and hashes;
  indispensable state may exceed the target with an explanation, never truncation.
  At a stable checkpoint, persist this packet before a session transition; the
  next session reads it and verifies the live plan status/ref before continuing.
  Include a patch reference covering staged, unstaged and relevant untracked
  content. A changed SHA invalidates prior proof until revalidated.
  Even at the same HEAD, compare live bytes and check inputs. On drift
  or inaccessible evidence, reopen affected checks and review per review-rounds.
  Use accessible references across hosts. Carry decisive facts if links are local.
  No automatic clear, compaction or restart. Phase changes do not unload skills;
  do not replay old procedures as current work or erase their unresolved decisions.

## Execution discipline (slice loop & anti-stall)

Apply these rules throughout implementation on every model (mandatory for small/local models):

- **Just-in-time context:** read only what the active slice needs, which includes the callers and existing tests of the code you edit, before you edit it. Locate symbols with a search, then read the range, or one file per call of the file reading tool. Never print several whole files from one shell command (`cat a b`, a loop, a glob), however small each one is: past the tool limit their sum comes back as a preview and must be read again. Reread only what changed or the exact text an edit needs. Never preload unrelated files or dump verbose logs into context.
  - Review findings: work in small groups that touch the same files. Read for the group, edit, run its focused test, then open the next group. Never load every file the findings name before the first edit. Every finding still ends in a fix or a proved refutation.
  - Before a long reading phase and after each group, record in `PLAN.md` § Notes / Handoff each finding, the chosen fix, its files and symbols, its test and what is done. After a context summary, resume from these notes and read only the ranges the next edit needs.
- **One green slice at a time:** finish `edit → focused check green → git diff --stat scope check → commit + flip slice to done in PLAN.md` before reading files for the next slice. Never commit generated build artifacts (`dist/`, `build/`) or omit `.gitignore` for `node_modules/` and `dist/`. **Never commit or mark a slice `done` while its declared check is red, errored, or skipped** ("probably timing/flake" is a violation — fix root cause with an ephemeral free port, fresh headless profile and process teardown, or stop as `blocked`). Once the slice's check passes with its intended assertions executed, stop verifying that slice — do not spin in ad-hoc self-test scripts.
- **Targeted edits & clean first write:** use small `edit` hunks on existing files; reserve `write` for new or small files (`<= ~150` lines). Never rewrite large existing files via `write` or shell heredocs (`cat > ... << 'EOF'`). Omit inline comments on the first pass so `no-comments` never triggers rejection loops.
- **Anti-reward-hacking:** never weaken assertions, lower numeric AC thresholds (e.g. canvas color counts, contrast, payload bounds), replace scene geometry/backgrounds with flat bright fills, add `.skip`/`.only`, or catch/swallow errors to turn a red check green. After 2 failures on a visual/canvas check, inspect the saved PNG directly or stop for Step 10 (`plan drift detected`). If reality contradicts a READY check or criterion, stop for Step 10 (`plan drift detected`).
- **Fail-fast recovery ladder:** a rejected or token-truncated tool call leaves the file **unchanged** — inspect actual disk state before editing again. After **2 failures** on the same file, guard, or fix hypothesis (or **3 identical red checks** without a meaningful diff change), stop retrying variations: split the slice into smaller sub-steps, change approach, escalate to a stronger reviewer/model, or stop cleanly as `blocked` naming the concrete defect and eliminated hypotheses.

## Required Sequence

Steps 1–7 apply to plan routes only; the **small** tier and the **bounded fix**
follow their journey in Risk tiers instead (no plan file, no plan adversary, no READY gate).

0. Scope recon to the affected code. Cite file:line in the plan or task. Recon is parent-only unless the user opts into a scout.
1. A bounded fix may follow the plan-free journey above. An explicit plan request, including `/plan-implement`, keeps its plan gate. For an uncovered task run `workflow/skills/plan-loop.md`.
2. Verify the actual root plan covers this task.
3. Proceed only from `Status: READY` with concrete checks and required evidence.
4. A missing plan, DRAFT, CHALLENGED or incomplete evidence blocks a planned implementation.
5. High-risk: run the plan adversary per `workflow/skills/adversary.md` before editing (standard skips it).
6. Fold accepted findings; reconcile criteria and Decision Log.
7. Re-review material deltas, two passes per plan at most; implement only the approved current contract.
   At READY, an interactive user may choose a fresh `/implement` session
   using the plan handoff to avoid carrying planning exploration into code.
   Continue the current run by default; never automatically clear, compact,
   restart or impose a session transition.
8. Implement the still-`READY` plan steps (the task, for small) in order per § Execution discipline,
   keeping each slice minimal, scoped to its declared files, and green before advancing.
   A code behavior change ships with its tests per
   `workflow/spec.md`; a bug fix starts from a failing test that reproduces
   the issue, a valid neighbor and an invalid neighbor. Preserve the bounded
   input domain and verify the decisive runtime/corpus when applicable. Repeated
   findings in one family trigger a method reassessment before another patch.
   One writer per worktree until it returns.
   On Claude, prefer an existing fresh-context `worker` for a bounded slice
   when it saves substantial intermediate reads/edits/tests: its configured
   Sonnet/medium defaults apply. Delegation stays optional. Codex may use its
   available native worker when authorized; Pi keeps execution parent-only.
   Give only the slice, relevant files/invariants and proof commands; the
   parent verifies the diff and results before updating the plan.
   The parent remains the only `PLAN.md` writer and reads every integrated diff: a worker report locates the work,
   it does not evidence it.
9. Record progress in task markers or nested check `last run`.
   Material plan facts require reconciliation and fresh approval.
10. If facts materially invalidate route, scope, checks, or required evidence,
    stop as `plan drift detected`; update `PLAN.md` and do not continue until it
    is refreshed to `READY`.
11. For product-flow changes, exercise the affected flows through existing
    tests or a direct run. For persistent CLI/HTTP servers, prove persistence
    across a real **server restart** (not only a browser reload) and close DB
    handles on shutdown. For browser/UI/3D slices, run an ephemeral-port (`port: 0`)
    real-browser check that clicks/drives real controls, asserts DOM/HUD state
    across every transition (start → active → end/error/gameover → restart),
    asserts zero `console.error`/`pageerror`, saves PNG screenshots to disk and
    **inspects them** before review, and always closes browser pages and stops
    the server in `finally`. Human-only legs stay `blocked`.
12. Re-run the plan's focused checks after the product-flow check and each
    accepted fix — readiness never rests on checks predating the latest product-flow edit.
    Save verbose check output to a private artifact; capture the command's exit
    code before summarizing counts, failures and the artifact path. Read relevant
    ranges on demand. Preserve raw machine-consumed data, canonical
    streams and required review tables; summaries never replace decisive evidence
    or turn a failed command into success. No blanket output-rewriting hook.
    Match actual executed cases to required checks on this patch. Account for
    skips, empty runs, interrupts and late failures before claiming success.
    A green exit alone cannot establish that the intended assertions ran.
    Small tier and bounded fix (no plan): run the surface's own focused checks instead —
    the checks named by the task or the touched surface's suite.
    Mutation probe, on macOS only (standard, bounded fix included, and high-risk tiers, diffs touching executable
    sources: `.sh`, `.bash`, `.js`, `.mjs`, `.cjs`, `.ts`, `.tsx`, or an
    extensionless `bash`, `sh` or `node` script), once these checks are green: run
    `node <probe> --base <base> --test "<focused test command>"` with the
    plan's base commit (`git merge-base HEAD <default branch>`), adding
    `--check "<type-check command>"` when TypeScript is touched and one exists,
    and `--allow-write <dir>` only for a directory the test is known to write
    (from its code), recorded with its reason.
    Resolve `<probe>`: workspace `workflow/runtime/mutation-probe.mjs`, then `~/.pi/agent/workflow/runtime/`, then `~/.claude/workflow/runtime/`.
    It needs the macOS write sandbox and refuses inside another sandbox (on
    Claude Code, run it in the unsandboxed Bash mode) and where a denied write
    does not stop the writer (measured on macOS 14.4). Each survivor gets a
    killing test or a one-line justification (equivalent mutant, untestable
    side effect) in `PLAN.md` § Checks (the final report without a plan).
    Record in § Review Changes:
    - `mutation: N survived of M, K justified` (append `, no type check` when
      TypeScript was mutated without `--check`);
    - `mutation: n/a (<reason>)`: no mutable lines, no runnable test command;
    - `mutation: inconclusive (<reason>)` after fixing the check or test
      command once, as residual risk;
    - `mutation: unavailable (<reason>)` when the tool cannot be resolved or
      run (no sandbox, refusal), as residual risk, never a block.
    On another system the probe cannot run: do not call it and record nothing
    for it. There, and when mutation is unavailable or inconclusive, audit every
    new test file for vacuous assertions (`if (...) { expect(...) }`,
    `expect(x).toBeLessThan(x + k)`, unasserted event loops) and use an
    existing red reproducer or a safe isolated counterexample for each core
    invariant (e.g. one hit decrements health/shields by exactly 1 across
    multiple ticks; entity IDs stay unique across despawn/respawn).
    Show the expected failure and a passing control.
    Setup errors and unrelated failures prove nothing. Keep the probe label, if
    any, and residual risk, including any untested case. Never relax isolation.
12b. Combined local pre-review pass once checks are green: run 12b+12c together,
    keeping both scopes and records. Simplify **this diff only**.
    Stop at the first rung that holds; delete or rewrite what a higher rung
    already covers. No behavior change.

    1. Does this addition need to exist for the READY plan (the task, for small)? If not, delete it.
    2. Already in this repo? Reuse it; do not reimplement a nearby helper.
    3. Language builtin or stdlib?
    4. Native platform feature (HTML/CSS/OS/DB constraint)?
    5. Already-installed dependency?
    6. One straightforward expression or early return?
    7. Only then: the minimum that works.

    Cut from this change: unrequested interfaces/factories/config, non-doc
    comments, `any`/defensive try-catch hiding types, dead
    branches, duplicate helpers — readable beats clever. Never drop
    trust-boundary validation, data-loss handling, security, accessibility,
    or required tests.

    Re-run focused checks if anything was edited. Record `simplify: clean` or
    `simplify: removed N` in `PLAN.md`.
12c. Quality lens in that same pass, on the cumulative diff: invoke `code-quality` when the
    runtime exposes it, else the narrowest exposed domain or project skill,
    else compare the diff with 1–3 local sibling implementations. Record
    `quality: pass` (naming the producer) when a pass ran, or
    `quality: unavailable` (naming what is missing) with neither — then stop
    before completion; never present
    the missing pass as clean. Fix mechanical convention findings;
    report behavioral ones. Re-run focused checks if the pass edited anything.
    Record both `simplify:` and `quality:` in `PLAN.md` before dispatching Step 13 (`run-reviewer`).
    Skip only for pure docs or plan-only changes, and say so.
13. Review the **cumulative workspace patch that can ship** against `PLAN.md`
    per `workflow/skills/review.md` and `workflow/review-rubric.md`. Pin staged,
    unstaged, and relevant untracked implementation files in addition to the
    committed `git diff <merge-base-with-base-branch>...HEAD`. A clean
    single-commit branch may review that commit; per-slice reviews are insufficient.
    Pin once; high-risk dispatches fresh Logic and Spec hunters; standard
    runs its single review (§ Risk tiers). When its
    trigger fires, add the Threat hunter and write and run its attack tests
    (`workflow/skills/review.md` step 5b). Autonomous
    runs require fresh context (subagent reviewer or cross-model).
    Record `reviewer_model` and whether deciding-code rows were complete.
    Distinguish requested from effective model and family using runner evidence.
    Mark missing provenance unknown. Separate corrected from escaped defects. A
    `GO` without runtime deciding-code is invalid: `blocked` / re-review.
    Missing eligible runner or required authorization: `blocked`.
13b. Code-diff adversary per `workflow/skills/adversary.md`: **high-risk requires
    cross-family frontier** (no eligible route → `blocked`); **standard and small skip it**.
    An answer without effective-model provenance, or truncated, is rerun once;
    still unproven or truncated → `blocked`, never the fallback.
    Single same-family pass alone → `blocked` (the labeled single review of a
    bounded fix or a standard run aside). Name `adversary_model`.

    Review budget: two rounds per run, at every tier. Round 1 ends the review
    unless a finding blocks. After round 2 the run ships or stops on a defect it
    names, and never asks for more. `workflow/skills/review-rounds.md` says which
    findings block and what becomes of each. Add a regression test for each
    accepted review fix (or record a one-line waiver), rerun the checks after any
    fix, and record every round in `PLAN.md` § Review Changes.
14. Before archiving, verify in `PLAN.md` that zero slices or ACs remain
    `pending`, every check has a non-empty `Last run`, and every required review
    verdict (`logic`, applicable `threat`, and `spec: parent` with file:line
    coverage notes) is recorded. If any item is still missing, finish or mark the
    run `blocked` instead of archiving. Then archive the final implemented plan
    in `docs/plan/YYYYMMDD-short-slug.md`:
    fill `workflow/templates/plan-archive.md` (convention, hash gate and
    multi-repo rules: `workflow/plan-archive.md`); distill it as memory, do
    not raw-copy `PLAN.md`.
15. After archive and validation succeed, delete only root `PLAN.md`.
16. Otherwise keep it and report why.
17. Report the outcome per `workflow/answer-quality.md`, with any action still needed.
18. Before any push, run the project's complete relevant check group on the
    final diff. A red group blocks push even when focused checks passed. When
    the branch has an open PR, re-read its body against the final diff first
    (`workflow/pr-body-contract.md` § Honest status).

## Completion Evidence

Record the files or patch, tier, checks, review and adversary verdicts, reviewer provenance, deciding-code completeness, and applicable mutation, simplify and quality results. Preserve this evidence in the archive for planned work. For plan-free work the final report carries it directly. `workflow/runtime/factory-recipe.json` names the part of it a program checks on a Fleet order. This contract wins when they differ; change both together.
