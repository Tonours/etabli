# Orchestration Contract

Keep evidence requirements, stop conditions and labels across runtimes.

## Runtime Adapters

Scope claims to managed Pi and Claude integrations unless explicitly naming
native tools such as Codex goals. Local dispatch proves only that host.
Without wider evidence use `unknown`. Source alone cannot prove execution.

- Hooks only guard writes (ADR-0036); hooks and commands must not invent
  runtime primitives that the host does not expose.
- Single writer: `workflow/skills/implementation-loop.md` step 8. The current
  Pi profile remains parent-only while its subagent capability is `unknown`.
- A Claude `scout`, `reviewer`, or `adversary` agent report whose last line is
  not `STATUS: complete` counts as truncated: rerun or narrow it, never read it
  as clean. Review hunter templates end on the same line on every runner, Pi
  included.

## Background steps

A step expected to last minutes (adversary, PR review, long check group,
remote deploy) runs in the background:

- At launch, tell the user its log path and an ETA.
- Confirm it started from its first output lines right away; a silent start
  is a failure to fix, not a wait.
- On success or failure, send a push notification with the outcome
  (Claude: `PushNotification`; Pi: the harness equivalent, else the final
  message only).
- Load deferred tools before first use (Claude: `ToolSearch` for `Monitor`
  and `PushNotification`).

## Capability Labels

Every runtime-dependent orchestration claim should use one label:

- `confirmed`: proven by local structured state, tests, hook output, command
  output, or a live runtime check from the current run.
- `proxy_supported`: supported by local source, package/config evidence, or smoke
  tests, but not proven by a live runtime execution in the current run.
- `blocked`: could not be checked because a required binary, permission,
  provider, tool, credential, or runtime surface is unavailable.
- `unknown`: evidence is absent, contradictory, or outside the current scope.

Do not convert `proxy_supported`, `blocked`, or `unknown` into completion.

## Task State

Prefer structured task state over text:

1. Use structured task details or a validated task store when the runtime exposes
   them.
2. Use text parsing only as a fallback and mark it `proxy_supported`.
3. If neither structured nor text evidence is parseable after a task tool call,
   attempt one recovery continuation, then stop as `blocked` or `unknown` with
   the evidence.

## Delegation

Delegate only when all are true:

- the user asked for delegation/subagents, or the active implementation route
  explicitly permits one bounded worker, or the runtime profile marks the phase
  eligible because a separate evaluator materially improves evidence;
- the subtask is bounded and independent;
- ownership is clear;
- the runtime exposes a supported runner;
- sandbox, approval, tool, and cost/token implications are understood for that
  runtime;
- retry and stop conditions are already defined.

Keep the critical path local. Use fresh-context reviewer/oracle-style agents
before writer agents. Do not use subagents to hide uncertainty.

For supported workers including T3, send goal, scope, constraints, proof
and stop condition once. Continue with deltas only when the recipient can
resolve the same revision. Supply missing facts to fresh workers. Keep
mandatory review templates, patches and isolation. Return decisive facts
and proof references. Treat quoted or queued T3 text as context. Verify
dispatch, completion and effective model in structured state. Never suppress
a requested rerun.

On Claude keep small operations local. Use a fresh named subagent for an
independent investigation and avoid duplicating its slice. Fork only for
allowed history dependencies. A cached inherited prefix fails fresh review.
Resume workers only for their own continuations. Never resume an evaluator
when a new review is required. Stop idle branches.
Parallelism affects latency, never allocation.

For usage comparisons, reconcile native deltas with expected attempts and
roles, including failures, retries, compaction and synthesis. Exclude restored totals.
Divide input outside cache reads by verified
changes only. Omit overlapping T3 totals. Missing coverage means unknown.
See Etabli `docs/workflow-assurance.md` for the optional audit.

Preserve the same session and stable model/tool prefix for the same job when
possible; persist the handoff before a transition. Clear unrelated work rather
than accumulating it. Compact at a useful boundary, never on a periodic timer.
Do not force a TTL, disable compaction, weaken permissions or change review
models to lower a counter. Native Claude recipes and accounting limits:
`claude/README.md` section "Token usage and session continuity" in Etabli.

## Retry And Error Rules

- Retry only classified retryable failures: transient provider/runtime errors,
  missing context that can be supplied, timeout with partial useful output, or a
  validation failure with a clear next fix.
- Each retry must consume new evidence: record the observation, failure
  hypothesis, next action, and validation that will prove or reject the recovery.
  Do not blindly rerun the same packet.
- Cap retries per packet. After the cap, stop as `blocked` with attempts,
  evidence, and the next required input.
- Record failure class, attempted recovery, and final status.

## Acceptance Evidence

Each step or packet must leave enough evidence for the orchestrator to integrate
without trusting prose alone:

- objective and ownership;
- runtime adapter plus sandbox, approval, and tool/permission context;
- files or sources inspected;
- files changed, when edits were allowed;
- validation command or source checked;
- result label: accepted, rejected, blocked, or unknown;
- remaining risks.

Autonomous implementation loops are complete only when the implementation-loop
contract's completion evidence is present.

## Hybrid local execution and SOTA advisory

Bounded hybrid slices must state at most 3 files with `file:line` entries, one exact `Verify` command whose reproduction is deterministic with no open investigation, and no complex Git stack; the parent owns the mutation probe and the review.

A `qwen4-local` slice also states a slice id, `Inputs`, `Frozen`, `Forbidden`,
`Stop if` and a parent-held `Holdout` (path + sha256), as in
`workflow/skills/plan-loop.md` step 4. Scouts run qwen4 at thinking `low`,
never `off` (`off` loops on hard questions). When the user opts into scouting,
up to 2–3 independent read-only scouts may run in parallel against a detached
`HEAD` worktree (keeping the parent checkout untouched, leaving uncommitted
parent edits parent-only, and reserving 1 of 4 local slots for interactive
use). For standalone `qwen4-local` runs outside full hybrid orchestration, use
`scripts/qwen4-run` (`~/.pi/scripts/qwen4-run`), which arms `PI_SLICE_*`, D1-2B
nudge, wall-clock PGID timeout, and an external `--verify` retry loop that exits
`blocked` (`1`) rather than reporting fake-done (`3` on clean
`STATUS: BLOCKED`).

- **Threat model**: a model that takes shortcuts to report done, not an
  attacker. Code under the same account can defeat any same-account check;
  the script below stops shortcut cheats and makes deliberate tampering
  visible in the record. Writes to shared refs from the worker worktree are
  out of scope; `verify` lists such commits as `parent-authored`.
- **Worker worktree**: workers never run in the parent checkout. T3 uses
  `delegate_task` with `isolation: "worktree"`; standalone Pi runs in a
  worktree the parent created at the base. The worktree belongs to the parent
  run (one per local slice, not a separate run under
  `worktree-isolation.md`): created at the base, kept until `check` has
  written its record, removed after `integrate` or rejection. A terminal state
  without a recoverable worker checkout makes the slice `blocked`. Inputs
  prepared inside a check are prepared per phase: the Holdout and Verify
  commands each build what they need in their own dir, sharing no dir,
  `HOME` or `TMPDIR`.
- **Candidate check** (`local-candidate-check protocol: 1`): the parent runs
  `local-candidate-check check` from its trusted install
  (`~/.pi/scripts/local-candidate-check` or the Etabli checkout), never the
  worker's copy, once a terminal signal exists: a T3 structured terminal state
  (§ Task State), reached directly or after `task_cancel` (a pending cancel
  is not terminal); for standalone Pi, an exited Pi process with a recoverable
  worker checkout plus any of: the recorded handoff, a valid `PI_SLICE_EXIT`
  (`pi-slice-exit/1`, matching the launched Pi `pid`), or a launcher-observed
  `timeout` termination (`124`/`137`/`143`). Without one the slice is `blocked`. For any slice that creates or edits a CLI or HTTP entrypoint, the
  parent-held `Holdout` must invoke the real entrypoint on at least one
  happy-path (`exit 0` / `2xx`) and one error/edge case (never only an internal
  module import), while `--verify` must compile, typecheck, or run tests
  without triggering a CLI's side-effecting `main()`. Disambiguate file-path
  versus inline-data CLI flags explicitly in the slice contract, and ignore or
  avoid untracked tool caches (`node_modules/.vite`, etc.) in repos without
  `.gitignore`. The check freezes one tree, so
  late writes cannot enter it, and rejects an out-of-slice path, a gitlink
  anywhere in the tree, a symlink leaving the tree, a red Verify or a red,
  missing or altered Holdout. The worker's report and exit code never accept
  a candidate. A path with any `filter` attribute (e.g. Git LFS, even with a
  global driver), a symlink leaving the tree at the base, or a non-UTF-8 path
  is refused, never accepted, and the slice goes `Owner: sota`; submodules are rejected, not checked. Records, `--out`, `--holdout`, `--contract`, `--deps-dir` sources and the registry live outside
  every checkout; the script refuses them inside the checked or parent
  checkout. For repos whose checks need untracked dependencies (e.g.
  `node_modules`), pass `--deps-dir <parent-store>:<rel-target>`: the script
  refuses any store inside a checkout or containing absolute/escaping symlinks
  (workspace-monorepo relative links leaving the store are unsupported), then
  copies the store independently into each materialized phase after freezing
  the candidate tree so Holdout, Verify and the store share no directory path
  and dependencies never enter `candidate.patch` or `record.tree`.
- **Integrate and registry**: on accept the parent runs
  `local-candidate-check integrate` in its own clean checkout; it validates
  the full parent-accept schema emitted by `check` (empty `reasons`, valid Git
  OIDs, 1–3 `files`, `changed` subset of `files`, green non-timed-out `holdout`
  with matching `sha256 === expectedSha256`, green non-timed-out `verify` with
  non-empty `command`, absolute `contract.path` and `contract.sha256`), commits
  the checked tree on the base, and appends a line to the run registry (a file
  outside the workspace, named in `PLAN.md`). Hand-authored partial records or
  registry lines are forbidden and refused. An advanced parent branch or a
  dirty checkout refuses; relaunch the slice on the new base without counting
  a rejection. Review reconciles the registry with
  `local-candidate-check verify` over `<run base>..<pinned head>`
  (`workflow/skills/review.md`), re-validating the full accept schema, verifying
  that `entry.contract.path` matches `record.contract.path` and resolves
  outside every checkout (`realpathSync.native`), and cross-checking `git diff`
  against `record.files`/`record.changed`.
- **Rejection path**: rejection is a parent decision. Discard the candidate,
  then relaunch once with an amended slice (back through the READY gate when
  the contract changes) or implement the slice yourself. A second rejection
  sets `Owner: sota`. Log rejections in `PLAN.md` next to the advisory
  counters.
- **Launch preflight**: before following the resolved contracts, the parent
  runs `local-candidate-check preflight --file` on the resolved
  `orchestration.md`, `review.md` and `review-spec-hunter.md`. Each carries
  `local-candidate-check protocol: 1`; a `stale` file (e.g. a `PROTECTED`
  project copy) means refresh it or set `Owner: sota`.

- **Model, role boundary & Pi profile**:
  `basalt-local/qwen4-35b-a3b-abliterated` (`family: qwen`,
  `workflow/runtime/model-routing.json` `hybrid_plan_local_impl`), compatible
  with ADR-0061 `codemode.mode: "only"` + `defaultThinkingLevel: "low"`
  (empirically calibrated 2/2 in 4-6s, keeping `no-comments` and `pr-body`
  guards active). **SOTA-only hybrid
  parent & integration ownership**: `qwen4-local` is strictly a bounded-slice
  worker (`1–3` leaf files) or read-only scout, never the hybrid parent
  orchestrator, never the author of cross-file service integration or wiring
  (`Owner: sota`), and never hand-authors `record.json` or `registry.jsonl`.
  On non-work-org repositories, mentioning `qwen`, `qwen4`, `hybrid`, or
  `hybride` on a SOTA parent (`claude-opus-5-5` `high`, `gpt-6.3-astra`
  `medium`, or `gemini-4-neon` `high` per `model-routing.json`
  `sota_parent_pool`) automatically sets `Execution: hybrid` in
  `/plan-implement` and `/plan-loop`. From a local Qwen Pi session,
  `pi/extensions/qwen4-hybrid-router.ts` (opt-out `PI_HYBRID_ROUTER=0`)
  intercepts `/plan-implement`, `/plan-loop`, `/review`, or `/adversary` when
  mentioning `qwen`, `qwen4`, `hybrid`, `hybride`, or `sota` and dispatches via
  `scripts/hybrid-sota-dispatch` (enforcing read-only mode on `/review` and
  `/adversary`).
- **Non-blocking async `d1-2b` advisory nudge**: on personal hosts where
  `clef-local` (`d1-2b`, `workflow/runtime/d1-client.mjs`,
  `model-routing.json` `d1_local`) is configured in `CLEF_LOCAL_*` env or host
  `models.json`, `pi/extensions/qwen4-tool-loop-guard.ts` dispatches a strictly
  non-blocking asynchronous loop check on `turn_end` at `runTurns` 6, 9, 12, 15
  (hard-capped at `4` calls and `2` nudges per run; `<= 600`-char sanitized
  `clipMiddle` summary of the last 4 top-level tool calls; `spinning` gate
  `p >= 0.85` & `confidence >= 0.70`; neutral wording with zero local model or
  provider names; `AbortController` cancelled immediately on `agent_end` /
  `session_shutdown` / resets; process-global circuit breaker; total
  fail-open; automatically disabled inside work-org repos listed in
  `~/.config/etabli/work-orgs`). The nudge is advisory only (`triggerTurn: false`): it never
  blocks tools, never calls `ctx.abort()`, never writes `PI_SLICE_EXIT`, and
  never replaces `SLICE_BUDGET` or `local-candidate-check`. Opt out via
  `PI_D1_NUDGE=0` or `PI_D1_DISABLED=1`. **Trust boundary**: sanitized tool
  summaries (`<= 600` chars) are sent to the configured `clef-local` host,
  assumed to share the same private LAN/Tailscale boundary as `basalt-local`.
- **5 objective triggers**:
  - `FAILED_HYPOTHESIS_2X` — 2 failed attempts on the same fix hypothesis;
  - `IDENTICAL_RED_3X` — 3 identical red check runs without a new diff;
  - `PLAN_DRIFT` — observed fact contradicts `PLAN.md` or an edit requires a
    file outside declared `Files / symbols`;
  - `SLICE_BUDGET` — top-level tool-turn cap (`kind=turns`, default `12` via
    `PI_SLICE_MAX_TURNS`) or external wall-clock deadline (`kind=seconds`, via
    parent `timeout -s TERM -k 15` in standalone Pi or `task_cancel` in T3);
  - `POLICY_OR_GUARD_BLOCK` — write guard block, temptation to weaken
    tests/types, or an unaddressed high-risk/public-API/security decision.
- **Slice budget launch & parent decision table**: standalone Pi launches each
  local slice with `PI_SLICE_ID=<id>`, `PI_SLICE_MAX_TURNS=12` (range
  `1..1000`), and `PI_SLICE_EXIT=<mktemp-dir>/exit.json` in a dedicated
  per-launch temp directory separate from any run or Holdout directory (never
  pass the Holdout path to the worker). The guard scrubs `PI_SLICE_*` from
  `process.env` on load and persists armed state across reloads; malformed or
  absent env fails open. Unarmed T3 delegates keep the external wall-clock
  deadline via `task_cancel`. After any terminal signal (including
  `SLICE_BUDGET`, which may occur after a green `Verify`), the parent always
  runs `local-candidate-check check` first:
  - `check` = `accept` → `integrate` (regardless of `exit.json`);
  - `check` = `reject` + valid `exit.json` (`pid` matches the launched Pi process) has `trigger=T` → `sota-advise` with `T` (treat a mismatched `pid` as absent);
  - `check` = `reject` + no `exit.json` + launcher exit `124`/`137`/`143` or T3
    `task_cancel` at deadline → `SLICE_BUDGET kind=seconds` → `sota-advise`;
  - `check` = `reject` + no `exit.json` + (T3 structured terminal state other
    than deadline `task_cancel`, or standalone Pi recorded handoff + exit `0`) →
    rejection path above;
  - `check` = `reject` + no `exit.json` + recorded handoff + other non-zero exit → `blocked`;
  - no terminal signal → `blocked`.
- **Escalation packet**: compact input containing `Goal`/`AC`/`Slice`,
  `Trigger` code, live `git diff` + decisive `file:line`, failing command +
  exit code + decisive error lines, eliminated hypotheses, and the specific
  question.
- **4 closed verdicts**:
  - `CONTINUE_WITH_FIX` — resume local slice with the targeted fix (forbidden
    on material `PLAN_DRIFT`);
  - `AMEND_PLAN` — parent ONLY writes `PLAN.md`, sets `Status: CHALLENGED`,
    and re-approves to `READY` per tier before resuming;
  - `ESCALATE_IMPLEMENTER` — SOTA takes slice ownership;
  - `ASK_USER` — human checkpoint.
- **Caps & failure states**: max `2` verdicts per slice and `3` per run; cap
  exhausted -> `blocked` uniformly across T3 and Pi CLI (matches
  `workflow/spec.md` § Rules). For plan-free `small` and opt-in scouting runs on
  `qwen4-local`, the triggers and `3/run` cap remain active; record each
  `[advisory]` line, provenance and handoff in the final report instead of
  `PLAN.md`. A `bounded-fix` runs on SOTA, or uses a hybrid plan with
  `local-candidate-check` when delegating to `qwen4-local`. Unavailable (`exit 2`) or timed-out (`exit 3`)
  advisory calls do not spend a verdict slot and retry once on the next
  eligible route; if all routes fail -> `blocked`. If the local endpoint drops
  mid-slice, preserve the working tree (`git diff` intact, never silently
  reset), record partial state in `PLAN.md` § Notes / Handoff, and hand off to
  an eligible fallback implementer.
- **Advisor authorship & cross-family intersection guard**: `AMEND_PLAN` and
  `ESCALATE_IMPLEMENTER` add the advisor/fallback family to `Author families`
  (using `RUNNER` + `REQUESTED_MODEL` conservatively when `EFFECTIVE_MODEL` is
  `unknown`). Advisory never counts as an independent cross-family review.
  Before accepting `AMEND_PLAN`, `ESCALATE_IMPLEMENTER`, or a fallback
  implementer, verify that the intersection of `author_family_routes` across
  `Author families ∪ {candidate}` remains non-empty; reject any candidate that
  empties the intersection and stop `blocked` if no eligible route remains.
- **Transports & script lookup**: in T3 Code, the SOTA parent adjudicates
  directly or via read-only `delegate_task`; in standalone Pi CLI, resolve
  `scripts/sota-advise` → `~/.pi/scripts/sota-advise` → `sota-advise` on
  `PATH` (absent -> `ADVISORY_UNAVAILABLE`). Log every advisory call in
  `PLAN.md` § Decision Log as
  `[advisory] slice=<N> trigger=<CODE> model=<effective> verdict=<VERDICT>`
  (log only the verdict and cited `file:line`, never raw secret-bearing
  excerpts).
- **Work-org confidentiality**: per shared agent rules, work-org PRs,
  commits, Linear tickets and review comments never name non-Claude model
  families (`gpt`, `openai`, `codex`, `glm`, `deepseek`, `mistral`, `gemini`,
  `grok`, `kimi`, `qwen`, `qwen4`, `qwen4-local`, `qwen3.6`, `llama`, `llama3`,
  `gemma`, `gemma4`) or local stack providers (`basalt-local`, `clef-local`,
  `d1-2b`, `LiquidAI`, `Liquid AI`, `lfm3`, `lfm3-d1`, `llamacpp`, `local-mlx`)
  or their separator/version variants.

## Runtime Notes

- Pi lacks Task* tracking (`pi-tasks` absent). Use `PLAN.md`.
- Pi Code Mode runs in QuickJS: `setTimeout` is undefined (`ReferenceError`),
  and oversized multi-step scripts or large shell scripts inside JS template
  literals trigger frequent JS syntax errors. Keep `codemode` scripts short,
  synchronous/awaited on tool promises only, and focused on one concrete step;
  never spend more than 2 turns debugging an ad-hoc self-test script (prefer
  running the declared `Verify` command or concise inline checks).
- On Claude and Codex, pair native `/goal` where available with a measurable
  outcome and an iteration or time cap. Record evidence in `PLAN.md`.
- Hooks do not route or inject context, and they do not replace task state or
  completion evidence.
