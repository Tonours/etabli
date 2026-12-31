# Review Rubric

Run a production-minded review. Parent hunts via isolated hunters, then filters.

## Intent

The parent writes one Intent paragraph (user message, PR body, or commits)
after pinning the patch once; hunters receive it. When the branch under
review (the current branch for workspace and branch targets; for
`commit <sha>`, only a branch the request names) carries a ticket id
(`workflow/git-contract.md`), the parent copies that ticket's acceptance
criteria into the Intent when the runtime exposes the tracker, and otherwise
says in the Intent that the ticket was not read. Logic does not treat
Intent or `PLAN.md` as correctness authority.

## Hunt and filter

Procedure (pin once, Logic then Spec hunter, Threat hunter when triggered,
Standards lens, lead filter):
`workflow/skills/review.md` § Hunt and filter.

## Review stack

### 1. Self-check

- sanity-check the pinned diff; verify focused validation ran; flag
  incomplete or partial states

### 2. Plan compliance (Spec hunter)

- compare the pinned diff against `PLAN.md` or PR/user intent: scope,
  non-goals, invariants, done criteria, changed-file alignment, complexity drift
- the change is the diff between the base and head commits given to the reviewer
  (`git diff <base>...<head>`). Commits that came by merging the base are not
  part of it. Edits made in a merge commit are part of it
- a finding that the change adds, removes or alters something outside the
  authorised scope names a path and a hunk of that diff, run for that path
  first. Empty diff: no finding. A real one keeps its severity
- an earlier scope objection gets the same check on the current base and head.
  It stands only with a quoted hunk, not because the code is in the head. Empty
  diff: resolved, with the command and its result. Nobody's word replaces the diff

### 3. Context retrieval (Logic hunter)

Before a verdict, open what decides it: the **resolver** for any multi-source
value, **mapper/guard** for status and error paths, callers/callees and
sibling implementations of each changed function, the pinning tests, and
whatever can write or mutate a captured value across an `await` or async
boundary. Stop when further reading stops changing your mind.

### 4. Adversarial review (Logic hunter)

Assume the happy path is covered; hunt around it: edge cases, regressions,
safety, recovery. Run these relational lenses, state what each found,
including nothing:

- **precedence** — two sources for one value, which wins?
- **degraded modes** — dependency absent, unconfigured, unreachable, slow?
- **impossible states** — types representing combinations the code never produces?
- **prose versus machine-readable** — description matches the declaration, not just the code?
- **exhaustive reachability** — every reachable outcome declared, every declared outcome reachable?
- **asymmetry** — inverse operations round-trip; rule applied to one sibling only?
- **boundary drift** — one concept in two places, still in agreement, which is authoritative?

### 4b. Threat and system surface (Threat hunter)

When an access decision, trust boundary or public API contract changes
(`workflow/skills/review.md` § Hunt and filter, step 5b), an isolated Threat
hunter replays the Intent's threat over the whole repository: who controls each
deciding input, every entry point to the protected asset, what reused guards
really refuse, which deferrals the change depends on, and who breaks on
deploy. Its attack tests turn findings into `proven`, `refuted` or `unproven`.

### 5. Convention & pattern fit

When the parent set `Standards: yes`, the Logic hunter records Convention as
`deferred: Standards hunter`, issuing no second convention verdict.
The Standards hunter loads `code-quality` when exposed, else the narrowest
domain or project skill; if none, compare against **1–3 sibling
implementations**; if neither exists, record `not run` (never a clean pass).
When `Standards: none`, Logic keeps that sibling/`not run` rule.

A convention finding needs: changed `file:line` in the target diff, sibling
pattern `file:line` (or named skill rule), and impact on correctness or
operability — the concrete failure (input or state → wrong output) — not
preference or maintenance taste.

### 6. Refute before reporting

For each candidate, argue the opposite and try to make it stick — what would
have to be true for this to be correct? Is there a caller, default, guard,
or test that already prevents it? `pre-existing`, `intended`, `out of scope`
and `owned by <ticket>` refute nothing when the change's stated goal depends
on that code; a declared follow-up sets the disposition (`accepted risk:
<ticket>`, human checkpoint), never removes the finding. Then apply the
evidence bar:
a finding ships only with a concrete failure — specific input or state, the
path it takes, the wrong output. "Looks fragile" or "consider hardening" are
open questions, not findings. Lead filters after the hunt; it does not
re-hunt the diff.

### 6b. Uncertainty and severity

Severity describes the consequence, never the strength of evidence. Logic puts
any concrete runtime-failure candidate whose decisive step is unverified under
`### Open questions`, with potential severity, scenario, missing evidence and
next check. It is material at any severity and blocks both GO and GO WITH NOTES
until verified or refuted; it is neither a confirmed finding nor a low-severity
substitute. Generic background questions without a concrete failure do not
block. Threat keeps its separate proven/refuted/unproven dispositions.

### 7. Human checkpoint

- explicitly say when a human should arbitrate: accepted risk, ambiguous
  tradeoffs, replans, broad impact

## Mandatory output tables

### Lens table

Every row mandatory on the Logic hunter. A lens without a concrete opened
`file:line` is `not run`, never a pass (Convention may be `deferred: Standards hunter`). On `Verdict: GO` or `Verdict: GO WITH NOTES`, every lens row carries `file:line`, `absent` (Prose row only, no behavior named in prose), or `deferred: Standards hunter` (Convention row only, `Standards: yes`). A `not run` row blocks `Verdict: GO` and `Verdict: GO WITH NOTES` alike: a notes verdict is not a workaround for a skipped lens. Any other cell is a `not run` skip, and a skip is not a result (Convention §5 excepted: its no-skill, no-sibling `not run` is a recorded gap, never a pass).
The Prose row lists **each behavior named in prose**: its declaration —
parameter, schema entry, config key — `file:line`, or `no declaration →
finding`; `absent` only when prose names none.

| Lens | Checked (file:line) | Found |
| --- | --- | --- |
| Precedence | | |
| Degraded modes | | |
| Impossible states | | |
| Prose vs machine-readable | | |
| Exhaustive reachability | | |
| Asymmetry | | |
| Boundary drift | | |
| Convention & pattern fit | | |

### Deciding-code table

One row per **runtime behavior** touched by the diff (API, auth, mapping,
config, precedence, error path). Docs-only or pure rename rows may be omitted
with an explicit `n/a — no runtime behavior`.
The whole-diff `n/a` is an artifact-backed claim: the row lists every changed path, and each must be a document or pure rename; any other changed path makes the rows mandatory and the bare `n/a` an invalid skip.
A row whose behavior captures a value for reuse across a boundary names the
writers that can change it in the window.

| Changed behavior | Deciding code opened (file:line) | Sibling / resolver | Result |
| --- | --- | --- | --- |

A non-trivial runtime row with empty deciding code or `not run` **blocks
`Verdict: GO`**. `GO WITH NOTES` is not a workaround for unopened deciding code.
A runtime behavior with no row, or a missing or empty deciding-code
table, on a runtime diff blocks `Verdict: GO` too.

## Inputs

- parent-pinned patch text; `git status --short` / `git diff --stat` for target resolution only
- Intent paragraph from the parent; `PLAN.md` or PR/user intent for the Spec hunter only

## Evidence rules

- Bounded read-only inspection of nearby code, tests, config, or docs — only
  to confirm or reject a suspected finding.
- Do not edit files, install dependencies, or run broad/slow validation unless explicitly asked.
- Treat missing validation as a finding only when you can name the unvalidated
  input, the reachable entry point that passes it, and the wrong output it
  produces; otherwise it is an open question, not a finding.

## Look for

- correctness bugs, regressions, security or safety issues
- missing validation or weak verification (evidence-barred)
- maintainability issues that affect correctness or operability
- convention or pattern drift against sibling implementations (with local anchor)
- plan drift — the work no longer matches the approved contract
- unrequested abstraction, new dependency, reinvented stdlib, or
  comments/`any`/try-catch papering over the change

## Findings format

For each issue include:

- `severity:` `high | medium | low`
- `file:`
- `line:` or `line_range:`
- `issue:`
- `impact:`
- `review_comment:` one concise inline-ready comment suitable for a GitHub-style thread, without code fences or tables
- `suggested_fix:`

Use `line_range:` for multi-line findings.

Emit findings sorted by severity — `high`, then `medium`, then `low`; any other order is invalid.

If human arbitration is needed, add:

- `human_checkpoint: yes`
- why the reviewer is escalating

Only report findings grounded in the reviewed diff. Verify that every reported line or range exists in the supplied diff before including it. Two exceptions. A Logic finding may cite unchanged code of the head when the change triggers, exposes or relies on it, and then explains the link with the diff. A Threat finding may cite an entry point, guard caller or deciding input outside the diff when its tables show it reaching the asset the change protects. If no issue names its concrete failure (input or state → wrong output), put exactly `No findings.` as the only finding — style, whitespace, and behavior-preserving renames never qualify, at any severity — and do not wrap it in severity/file fields.

## Verdict

End with a final line in this exact shape:

- `Verdict: GO`
- `Verdict: GO WITH NOTES`
- `Verdict: BLOCK`

**GO** and **GO WITH NOTES** require: every runtime deciding-code row filled with a real `file:line` (or a whole-diff `n/a` whose listed paths are all documents or pure renames), no lens row left `not run` or unsanctioned, and a complete Threat report (all six tables, none `partial:`) whenever the Threat trigger fired. A `proven` Threat finding, or an `unproven` high one, is `BLOCK`.
Unresolved material Logic candidates under Open questions also require `BLOCK`.
Notes on `GO WITH NOTES` state remaining risk or test gaps only — never a style, naming, or formatting change request.

## Rules

- No style nitpicks: naming, formatting, or whitespace without the concrete failure is not a finding at any severity.
- Never use `OK`, `APPROVED`, `PASS`, or other verdict words.
