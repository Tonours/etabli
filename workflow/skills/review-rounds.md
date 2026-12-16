# Review Rounds

Bounded re-review machine for implementation runs. Open it only
when a round returned blocking findings, a fold or re-review is due, or
CI-driven commits landed after a review (`workflow/skills/implementation-loop.md`
step 13b, or a bounded fix's or standard single run's review). A clean T1 with no follow-up stops here.

## Review budget machine

One T/D counter per run. T = full tour (hunters + code_diff adversary, fresh
context, pinned patch + SHA). D = delta round (fix diff vs previous
pinned patch ONLY; Logic hunter + the finding's hunter family, fresh;
hunter unavailable → `blocked`). T1/T2/D1/D2 are POSITIONAL: the
first/second round of that kind SPENT in this run; re-entry with none
left goes `blocked` instead of reusing a spent round.
Blocking = an accepted finding of high severity or an unmet AC, or a
`BLOCK` verdict. A round is
`clean` when its review is not `BLOCK` and every code_diff adversary of
the round is `GO`/`GO WITH NOTES` with no blocking accepted finding.
A non-blocking note alone spends no round. List it in the final report or verify the correction. `widening` on a T round counts as findings.
- Clean (any round) → VALIDATE. For a later correction check § Narrow follow-up first. A fold or fix within the delta bar
  (§ Delta re-review) takes the next unspent D; a larger one takes the
  next unspent T.
- T1: findings → fold → T2. T2: findings → fold → next unspent D.
- D: findings within delta → fold → next unspent D. Widening beyond
  delta → next unspent T. Nothing left → `blocked`.
Adversary: every T round and any ordinary D round after a findings round
or touching a contractual surface; at least one such
pass must follow the round's last change. No code_diff adversary
may follow the closing clean round once no round remains or the run
completes.
Limit cases: (a) D2 findings → `blocked` (D exhausted);
(b) widening with both T spent → `blocked` (T exhausted);
(c) out-of-delta change during D → full tour or `blocked`.
Each round is recorded in `PLAN.md` § Review Changes.

## Bounded fix and standard

Standard hybrid uses the full T/D budget and independence rules above.

A bounded fix (`workflow/skills/implementation-loop.md` § Risk tiers) has a
smaller budget: its single review is T1, and blocking findings fold into one D1
by a fresh reviewer of the same kind. Still blocking after D1, or a fix that
leaves the surface → upgrade to standard with a plan, never a second T.
With no plan, record each round in the final report. A standard single run has the
same budget, its D1 over the whole cumulative patch (§ Delta re-review
escalations met); a high finding is rejected only by a cross-family D1, never
the implementer alone. Still blocking after D1, a fix on a high-risk surface,
or a review due with T1 and D1 spent → high-risk: plan adversary on the
current plan before more edits, then a full tour as the next unspent T. Spent
rounds stay spent across upgrades: a bounded fix upgraded after T1 and D1
reaches high-risk's T2, never a fresh T1.

## Narrow follow-up

Use at most once per run after a clean cumulative review to address a non-blocking note from that review. Pin the unchanged base, reviewed head, new head and exact delta in a clean committed checkout. Require the reviewed head to be an ancestor. Honor any explicit request for a fresh full review.

- Identical tree: if both heads have the same Git tree ID, rerun the focused check and carry forward the cumulative verdict. A baseline revert that changes the tree cannot use this branch.
- Changed tree: allow one file and at most 50 changed lines, within the reviewed scope and the note. Apply the ordinary path exclusions and inspection rules below. The only path exception is a single regular 100644 Markdown report directly under docs/research/, used as human prose. Archives, ADRs, other docs and tests, including fixtures, take the ordinary gate. Never use this branch for review or workflow policy, hooks, guards, settings, locks, deployment, permissions, public interfaces, storage or other material behavior change.

For an eligible changed tree, spend one D slot on a fresh Logic hunter over the pinned delta. Use standard routing with Spec in the parent, or a cross-family effective model at high-risk and standard hybrid. Blockers, unavailable routes, exhausted D slots, missing evidence, changed base, rebase or unclear scope follow the ordinary gate. A required Threat pass still applies.

Record both heads, delta hash and proof. Keep the cumulative review as the anchor and apply the ordinary gate to any later change.

## Delta re-review

After CI-driven commits that touch runtime code on a PR branch (standard single: its cumulative D1 instead):

Delta = ancestry test (`git merge-base --is-ancestor <reviewed-sha>
HEAD`, fail → full review) + `git diff --numstat -z <reviewed-sha>
HEAD` + unstaged (`git diff --numstat -z`) + staged (`git diff --cached
--numstat -z`) + untracked impl (`git ls-files --others
--exclude-standard -z`, minus `*.log`/`*.tmp`/`.DS_Store`, full
`wc -l`; unreadable → full review); staged/unstaged numstat that
fails to parse (unreadable output) → full review as well; any
status change after enumeration → recompute. Lines = Σ added+deleted. Binary (`-`),
ambiguous rename, or unclassifiable → full review. Escalate to a
FULL review (hunters + adversary) when delta > 50 lines (heuristic:
past it, partial re-read no longer beats full; any doubt → full),
or it touches contractual surfaces (`workflow/`, `scripts/`,
`tests/`, `skills/`, `claude/scopes/`, `.github/`,
`AGENTS.md`, `PLAN_TEMPLATE*.md`, `docs/`, `.mcp.json`, locks,
`*.policy.json`), or any rebase happened (proof invalidated).
Generated-records row-only deltas (closed list:
`skills-lock.json` — with every changed fingerprint recomputed from
its pinned source via the verify procedure — and the rest identical
over canonical `jq -S` parsed values) get a schema check. Negative pin: a lone changed
fingerprint that does not recompute from its source → FULL review.
Otherwise Logic hunter on the new diff only, justified:
post-full-review small delta.
