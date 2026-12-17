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

- **Model & Pi profile**: `basalt-local/qwen4-35b-a3b-abliterated`
  (`family: qwen`, `workflow/runtime/model-routing.json` `hybrid_plan_local_impl`),
  compatible with ADR-0061 `codemode.mode: "only"` +
  `defaultThinkingLevel: "low"` (empirically calibrated 2/2 in 4-6s, keeping
  `no-comments` and `pr-body` guards active).
- **5 objective triggers**:
  - `FAILED_HYPOTHESIS_2X` — 2 failed attempts on the same fix hypothesis;
  - `IDENTICAL_RED_3X` — 3 identical red check runs without a new diff;
  - `PLAN_DRIFT` — observed fact contradicts `PLAN.md` or an edit requires a
    file outside declared `Files / symbols`;
  - `SLICE_BUDGET` — > 12 tool turns on one atomic slice without passing
    `Verify`;
  - `POLICY_OR_GUARD_BLOCK` — write guard block, temptation to weaken
    tests/types, or an unaddressed high-risk/public-API/security decision.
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
  `workflow/spec.md` § Rules). For plan-free `small` and `bounded-fix` runs on
  `qwen4-local`, the triggers and `3/run` cap remain active; record each
  `[advisory]` line, provenance and handoff in the final report instead of
  `PLAN.md`. Unavailable (`exit 2`) or timed-out (`exit 3`)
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
  commits, Linear tickets and review comments never name `qwen` or
  `basalt-local`.

## Runtime Notes

- Pi lacks Task* tracking (`pi-tasks` absent). Use `PLAN.md`.
- On Claude and Codex, pair native `/goal` where available with a measurable
  outcome and an iteration or time cap. Record evidence in `PLAN.md`.
- Hooks do not route or inject context, and they do not replace task state or
  completion evidence.
