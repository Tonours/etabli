# Review Rounds

How many reviews a change gets, and what becomes of their findings. Open this
file when a review returns a finding, or when a commit lands after one.

A change gets two rounds at most, at every tier. Then it ships, or it stops on
a defect it names. Never ask for a third round: the owner settled that
(ADR-0075).

## Rounds

- **Round 1** is the tier's review of the cumulative patch: the hunters and the
  code-diff adversary at high-risk, the single review of a standard run or a
  bounded fix.
- **Round 2** sends the same reviewers in fresh contexts. They get the new patch,
  its current base and head commits, and the findings of round 1, each one fixed
  or answered with evidence. A scope objection is checked again on that diff
  (`workflow/review-rubric.md` § 2).
- A finding **blocks** when it is high, shows an unmet acceptance criterion, or
  is a Threat finding that its attack test proved. The author's rejection does
  not change that. An open question counts at its potential severity. A `BLOCK`
  verdict for any other reason does not block.

| After | Blocking finding | Next |
| --- | --- | --- |
| Round 1 | no | ship |
| Round 1 | yes | fix or answer each one, rerun the checks, go to round 2 |
| Round 2 | no | ship |
| Round 2 | yes | § After round 2 |

To ship is to go on with `workflow/skills/implementation-loop.md` after its
review steps: the archive (14) with a plan, the report (17) without one. A
finding that does not block takes no round: fix it and rerun the checks, or
leave it. The final report lists it either way.

Load the code for the findings per `workflow/skills/implementation-loop.md`
§ Execution discipline, "Just-in-time context".

## After round 2

No review follows.

1. Reproduce each blocking finding: a test that fails because of it or, for a
   text, the two lines that contradict each other.
2. Fix what you reproduced and rerun the checks.
3. List the rest in the final report and in the PR body, with what you tried.
4. Ship. A run is `blocked` only on a reproduced defect or an unmet acceptance
   criterion that you cannot fix. Name it.

## What is not a round

- Sending a reviewer again because its report was missing, cut short, incomplete
  or without a proven model. The limits are in `workflow/skills/adversary.md`
  § Code diff mode.
- Writing and running the attack tests of a Threat report.
- A review of the pull request that gates nothing, such as `pr-council-review`
  or a review bot. Check its findings. § Commits after a round covers the fixes.
- A pass on `PLAN.md`. A plan gets two passes of its own. After the second, fold
  the accepted findings and set `READY`, or `CHALLENGED` on a blocker you name.

## What round 2 covers

The whole patch for a standard run or a bounded fix. At high-risk, only the
change since round 1 when all of this holds, and the whole patch otherwise:

- `git merge-base --is-ancestor <reviewed-sha> HEAD` succeeds and nothing was
  rebased;
- the change since that head is at most 50 lines, committed or not, untracked
  implementation files included;
- it touches no contractual surface: `workflow/`, `scripts/`, `tests/`,
  `skills/`, `claude/scopes/`, `.github/`, `AGENTS.md`, `PLAN_TEMPLATE*.md`,
  `docs/`, `.mcp.json`, locks or `*.policy.json`.

A round on the change alone takes the Logic hunter, the hunter of each blocking
finding, fixed or rejected, and the adversary.

## Commits after a round

- The patch is the reviewed one, rebased or not: rerun the checks, the verdict
  stands. On a clean worktree, `git diff <base>...HEAD | git patch-id --verbatim`
  gives the same id before and after the rebase.
- The patch changed, but no runtime behavior and no contract did, or only to fix
  findings that do not block: the same.
- Any other change, for example to repair the CI: take round 2 if it is unspent.
  Otherwise § After round 2 applies, and the red check is the reproduction.

## Tier changes

An upgrade adds no round. Before round 2, write the plan the new tier asks for;
round 2 is then its full review. After round 2 the tier no longer changes: follow
§ After round 2, and name in the report what would have raised it.

## Record

Each round goes in `PLAN.md` § Review Changes, or in the final report without a
plan: its number, scope, base and patch SHA, the reviewers with their effective
model, the findings and what became of each.
