# Review Contract

Shared contract for reviewing local changes, branch diffs, or commits.

Runtime adapters may add tool syntax or source-resolution details. They must not
change the read-only default, finding format, plan-compliance check, verdict
labels, deciding-code gate, or hunt/filter split.

## Purpose

Review changes for correctness, regressions, risks, validation gaps, convention
or pattern drift, and plan drift. Use `workflow/review-rubric.md` as the source
of truth when available.

Routing: any uncommitted change, branch diff, or commit pinned for
examination — whatever words the request uses (inspect, check, look at,
review) — IS a review: resolve the target, dispatch hunters, end with a
Verdict line. Free-form commentary without the contract is the failure mode.

## Hunt and filter

Parent pins the patch and Intent, then dispatches hunters. Lead filters.
Same-session Logic self-review is forbidden.

1. Resolve the target (below), then **pin the patch once** (capture `git diff` /
   `git show` bytes). Hunters receive that text and do not re-run `git diff`.
2. Supply Intent plus current plan/Decision Log to Spec, Threat and lead; omit
   these from Logic. Reconcile conflicts before dispatch.
3. Give hunters a short project-context brief from trusted scoped rules: changed
   areas, relevant invariants and known intentional exceptions with source paths.
   Code at the reviewed head must confirm any exception; prose alone refutes
   nothing. Keep ticket/plan acceptance criteria on the Spec axis. Detect
   language/UI surface. Set `Standards: yes` or `Standards: none` on the Logic brief.
4. Write the pinned patch to a temp file (must be non-empty). Dispatch
   **Logic hunter** with `workflow/templates/review-logic-hunter.md` in a fresh
   context. First line: `Axis: Logic`. Do not hunt Logic in the parent.
   Every runner delivers the hunter template's full text in the brief (Pi:
   `--append-system-prompt`; Claude and Cursor: the `Axis:` line, then the
   template text, then the Intent and `Standards:` lines and the patch file
   path). A brief that only names the template path is not a dispatch: the
   Claude reviewer does not open it. Record `template: inline` once every
   hunter brief carried its template, else `template: missing`.
   - Claude: `Agent` → existing `reviewer` agent. `runner: claude-agent`.
   - Cursor: Task with model `claude-opus-5-thinking-high`. Do not spawn
     `pi -p` from Cursor. `runner: cursor-task`.
   - Pi: isolated child with this argv: `pi --mode text -p --no-session
     --no-skills --no-extensions --no-context-files --tools read,grep
     --append-system-prompt <hunter-template> @<patchfile>`. The prompt file is
     the hunter template plus `Axis: Logic`, Intent, and `Standards: yes|none`.
     Pass `--model` only when its id is not `cursor/`. Bound the run with a
     timeout (default 600 s). Spawn failure or nonzero exit →
     `HUNTER_SPAWN_UNAVAILABLE`; timeout → `HUNTER_TIMEOUT`. Either
     sentinel stops the lead verdict. Record `hunter_model:` (or
     `hunter_model: default` when `--model` is omitted). `runner: pi-child`.
   Hybrid gate: when `Execution: hybrid` is active, use the cross-harness
   frontier intersection in `workflow/skills/adversary.md` for every required
   hunter and verify each effective model from its harness. An empty
   intersection or unavailable eligible routes block the gate. The inversion
   and Daily Pi fallbacks below apply outside hybrid.
   Author-family inversion: when the run knows every model family that
   authored the work (`workflow/skills/adversary.md` § Cross-harness frontier
   pool, step 1), the parent picks once per review a non-author route listed
   both in `pi_enabled_models` and in `author_family_routes` for every author
   family of `workflow/runtime/model-routing.json` (workspace, then
   `~/.pi/agent/`, then `~/.claude/`), and runs every hunter of that review
   (Logic, Spec, Threat) as a Pi child above with `--model <provider>/<model>`
   of that route, from a Claude or Pi parent; Spec and Threat are further
   children, never the parent (a standard single run's Spec aside: § Standard review). Standards stays where step 6 runs it. An
   unknown author (a PR reviewed from outside the run), no such route or no
   readable routing file keeps the runner above. A sentinel from any inverted
   child moves every hunter of that review to the parent's runner above once,
   re-dispatching hunters already returned; note the fallback and its
   sentinel under Consider. A standard single run takes neither fallback: it follows § Standard review.
   Hunter templates are self-contained; the parent reads the rubric for
   filtering. Open deciding APIs when needed. Unresolved inspection errors
   forbid GO. Helper executions capture native JSON. An empty patch is not a
   clean hunt.
   Dispatch **Spec hunter** (`workflow/templates/review-spec-hunter.md`,
   `Axis: Spec`) in parallel when the runtime can (Claude/Cursor), using the
   same runner and model as the Logic hunter; otherwise sequential. Daily Pi:
   Logic is the only child; after it returns, run Spec in the parent and
   record `spec: parent`; a standard single run uses this shape on every runtime.
   Accepted risk: that Spec pass shares the implementer's context (self-preference);
   Logic and the adversary stay independent.
   **Local candidates** (`local-candidate-check protocol: 1`): when
   `Author families` include `qwen`, a run that integrated no candidate
   records `Registry: none` in `PLAN.md`; its commits are parent work and the
   steps below are skipped. Otherwise, before every Spec dispatch run, from the
   trusted install (`workflow/skills/orchestration.md` § Hybrid),
   `local-candidate-check preflight --file` on the resolved `orchestration.md`,
   `review.md` and `review-spec-hunter.md`, then
   `local-candidate-check verify --repo <parent checkout> --range <run base>..<pinned head> --registry <file>`
   with the run base and registry named in `PLAN.md`. The range always starts
   at the run base; a delta range only serves to read the patch. A stale file,
   a mismatch, a missing or altered record or contract, or a non-accepted
   record makes the review `blocked`, not dispatched. Pass to the Spec hunter, under
   `Local candidate record`, each matched record built from its verified
   `record.json`, never `record.md`: slice, contract text,
   `Holdout: sha256 <holdout.sha256>; exit <holdout.exit>`, Verify command and
   exit, and the commit's own patch
   (`git show --no-ext-diff --no-textconv --no-relative --text <commit>`); then the
   `parent-authored` list.
5. If neither `PLAN.md` nor PR/user intent exists, record `spec: n/a` and skip
   the Spec spawn.
5b. **Threat trigger**: the diff adds or changes an access decision
   (authentication, authorization, permission, block, tenant or IP filter), a
   trust boundary (request headers, tokens, proxy chain), or a public API's
   accepted inputs or responses. Fired → dispatch **Threat hunter**
   (`workflow/templates/review-threat-hunter.md`, `Axis: Threat`) in a fresh
   context with the same runner and model as Logic (Pi: a second child with
   the same argv, after Logic), giving it the pinned patch, Intent, the
   repository tree, and the paths of memory-vault notes on the protected asset
   when the vault selected by `workflow/skills/obvault-memory.md` has any;
   record `threat: isolated`. Not fired → `threat: n/a`.
   With no Intent, Threat derives the asset from the patch and takes its
   Deferrals claims from code comments only.
   Attack tests: inside an implementation loop, the parent writes each attack
   test the report lists into the project's own test suite, runs it, and
   records expected versus observed. Each Threat finding becomes `proven`
   (the named assertion ran and failed with the wrong result), `refuted` (it
   ran and passed through the real decision code, the protection under test
   unmocked, next to a control request that the same code accepts) or
   `unproven` (anything else: no run, import, setup or skip failure, a mocked
   protection, no control). Dispositions: `workflow/templates/review-lead.md`.
   Green attack tests ship as regression tests and are part of the shippable
   patch the final review covers; adding them after a review is a
   delta under the normal budget (`workflow/skills/review-rounds.md`). A pure
   review request writes nothing: every Threat finding stays `unproven`.
6. If `Standards: yes`, run `code-quality` when exposed, otherwise the narrowest
   exposed domain or project skill. If none is exposed, compare the diff directly
   with 1–3 local sibling implementations. If neither a skill nor a relevant
   sibling exists, report the convention lens as `not run`; never present it as
   clean (see rubric § Convention & pattern fit). If `Standards: none`, record
   `quality: none` in the lead report.
   For a large patch, Logic inventories touched runtime behaviors, inspects
   groups with their callers/shared state, then checks interactions between
   groups. A missing group is incomplete coverage, never a clean result. Keep
   one pinned patch and the existing hunters; splitting inspection does not
   authorize extra passes or hide cross-group regressions.
7. Lead-filter with `workflow/templates/review-lead.md`. Do not re-hunt.

## Standard review

The single review of a standard single run (`workflow/skills/implementation-loop.md`
§ Risk tiers) replaces steps 13 and 13b there; no code-diff adversary follows.

- Shape: one Logic hunter child, then Spec in the parent recorded
  `spec: parent`, plus the Threat hunter on the same route when step 5b fires.
- Route: the author-family inversion route of step 4 when one exists;
  otherwise, or after a sentinel from it, the next non-author route of
  `workflow/skills/adversary.md` § Cross-harness frontier pool, recorded
  `runner: pool-route`: that route's own read-only command (Codex:
  `codex exec --sandbox read-only --model <model>`) with the full hunter
  template, the `Axis:`, Intent and `Standards:` lines and the pinned patch
  path in the brief. Never the parent's same-family runner while an eligible
  route is untried.
- Deadline: a Pi child runs with `PI_REVIEW_HUNTER_TIMEOUT=1800`, so a timeout
  meets the technical-unavailability bar of `workflow/skills/adversary.md`
  § Code diff mode.
- Provenance: a pool route records the effective model from the harness's own
  record; a pool-route answer without effective-model provenance, or any
  truncated answer, is rerun once, then `blocked`. A Pi child's requested
  `--model` id is its provenance (`hunter_model:`; `pi --mode text` prints no
  effective model).
- Every eligible route technically unavailable → one fresh same-family Logic
  hunter labeled `same-family`, recorded `cross_model: unavailable
  (<category>)`, with a residual-risk line in the final report.
- Re-review: `workflow/skills/review-rounds.md` § Bounded fix and standard.

## Target Resolution

1. Inspect `git status --short` and `git diff --stat` first.
2. Determine the target:
   - no args: review the cumulative workspace patch: committed branch diff,
     staged and unstaged changes, plus relevant untracked implementation files;
     a clean workspace falls back to the current branch against the default branch;
   - `uncommitted`: review staged, unstaged, and relevant untracked changes;
   - `branch <base>`: diff current branch against merge-base with `<base>`;
   - `commit <sha>`: review `git show <sha>`.
3. Read the shared rubric from `workflow/review-rubric.md`, or the harness
   fallback rubric only outside a workflow-scaffolded project.

## Review Scope

Review only the target scope; the Threat hunter reads the system around it. Cover:

- self-check;
- Logic-hunter correctness (lenses + deciding-code);
- Spec-hunter plan/intent fit;
- Threat-hunter attacker inputs, entry points, reused guards, deferrals and
  rollout, when the trigger fires;
- regressions, safety, validation;
- convention and pattern fit (Standards hunter, or Logic when `Standards: none`);
- plan drift;
- human checkpoint trigger when needed.

Do not edit files, install dependencies, or run broad/slow validation unless the
user explicitly asked for that level of review.

## Finding Format

Findings (fields, severity order, `No findings.`), the **lens table** and
**deciding-code table** (mandatory on the Logic hunter) and the final
`Verdict: GO | GO WITH NOTES | BLOCK` line follow `workflow/review-rubric.md`.
Keep findings axis-tagged. Lead output uses Act on / Consider / Dismissed.

`GO` is forbidden when any non-trivial runtime deciding-code row is empty or
`not run`, when any other lens row is `not run` (Convention §5's no-skill,
no-sibling gap excepted), when the whole-diff `n/a` lists a changed path that
is not a document or pure rename, or when `isolation: none`. `GO WITH NOTES`
is not a workaround for those gates. A triggered Threat axis without its
complete report (a table missing or `partial:`) blocks `GO` and `GO WITH NOTES`
the same way. A concrete unresolved material Logic candidate under Open questions
also blocks both passing verdicts. So do `template: missing` and a hunter report
whose last line is not `STATUS: complete`.

## Rules

- No style nitpicks unless they affect correctness or maintenance.
- Convention findings need a sibling pattern `file:line` or a named skill rule.
- Prefer minimal fixes.
- If a human should arbitrate risk, replan, or broad-impact tradeoffs, say so
  explicitly.
- If the request is to prove completion rather than review a diff, answer it on
  the `answer` route with evidence instead of treating it as code review.
