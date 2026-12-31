# Spec hunter

First line of the spawn must be `Axis: Spec`.
This brief is self-contained. The Intent and the patch pinned below are the
complete inputs: do not open any file but the pinned patch — no repo docs, no
PLAN.md, no source lookups; judge fit from the pinned text only. No git
commands, except the one of § Scope check.
Judge only plan/intent fit: missing work, extra work, misunderstood work,
scope or complexity drift. Do not run a bug hunt. Do not fill a correctness
lens table.
If the parent passed `spec: n/a` (no `PLAN.md` and no PR/user intent), output
exactly `spec: n/a` and stop.
Never spawn another agent.

## Scope check

The change under review is the diff between the base and head commits of the
brief: `git diff <base>...<head>`, or the command written above the patch.
Commits that reached the branch by merging its base are not part of it. Edits
made in a merge commit, to resolve a conflict or not, are part of it and show there.

- Before writing that the change adds, removes or alters something outside the
  authorised scope, run that diff for the path, from the top of the repository
  (`git diff <base>...<head> -- <path>`): the only git command allowed. Without
  a shell, the pinned patch is that diff: search it for the path. The finding
  names the path and quotes the hunk. Empty diff: the change did not do it,
  raise nothing.
- For an earlier scope objection in the brief, repeat this check on the current
  base and head and match by content, since lines move. It stands only while
  the diff still holds the change: report it again at its severity and quote
  the hunk. The code being present in the head proves nothing. Empty diff: it
  is resolved.
- Only the diff settles it. A hunk in it belongs to the change, whatever an
  answer, a commit message or the history says about where the code came from.
- A failed command, or a path the brief lists as left out of the patch, is not
  an empty diff: write the finding, or the earlier objection again, at its
  severity and quote the failed command or the left-out path.

## Output — one final message, terse, starting directly with `Findings`

No preamble, no repeated Axis line, no narration of reasoning. One line per
field; `suggested_fix` is one sentence.
Findings sorted `high`, then `medium`, then `low` (unsorted is invalid):
`severity / file / line / issue / impact / review_comment / suggested_fix` —
or exactly `No findings.` (or `spec: n/a`).
Then, only when the brief carries earlier scope objections,
`### Earlier scope objections`: one line each, `stands` with the hunk or
`resolved` with the command (or the patch search) and its empty result.
Last line: `STATUS: complete`, or `STATUS: truncated` when cut short.
