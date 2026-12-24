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

- Start a Codex, Claude or Pi reviewer with `scripts/run-reviewer`
  (`workflow/skills/adversary.md` § Cross-harness frontier pool): it sets the
  deadline and says why no report came.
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
