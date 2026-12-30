---
name: pr
description: Opens a PR or rewrites its body. Use for publication, not PR review.
---

# pr: open a pull request

The contract is `workflow/pr-body-contract.md` (repo copy, else the active harness workflow directory, including
`~/.codex/workflow/`, `~/.claude/workflow/` or `~/.pi/agent/workflow/`). It wins on conflict; this
skill is the procedure. The `pr-body` guard refuses a `gh pr create` or
`gh pr edit` body that misses the headings, carries AI attribution, has
non-ASCII prose, or names a non-Claude model in a work-org repo; it refuses a
`git commit` message on the same attribution and model-name rules.

## 1. Read the change

- Base: the default branch, or the parent branch of a stacked PR.
- Check the current base and head. Reuse a reviewed **committed** patch only
  when both SHAs and the diff scope still match. Otherwise capture
  `git diff <base>...HEAD`. Use `git log --oneline <base>..HEAD` for commit
  context. Inspect relevant hunks from the patch when drafting.
- Ticket: `fixes PRD-123` on its own line when the branch or commits name one.
- Repo template: `pull_request_template.md` under `.github/`, the root or
  `docs/`, any case. Keep every section and checklist, leave checklists
  unchecked, put ours inside its free-form description section. When the
  template already asks what changed and how it was verified, fill its
  sections instead of adding ours.

## 2. Draft the body in a file

````markdown
<one line: the change, not the problem>

<fixes PRD-123, only with a ticket>

## What

```diff
 submitForm
   createSession
+    expandSkillMention
     launchAgent
```

<one or two sentences on what the sketch cannot show>

## Why

- <the need>
- <a choice a reviewer would question>

## How to test

- `<command you ran>`: <result>
````

- **What** opens with one `diff` sketch: the shape before and after, drawn from
  the call tree, component tree, file layout, control flow, contract or config
  that changed. Read `visuals.md` and copy the closest example. It is a sketch,
  not a pasted patch: 15 lines at most, real names from the diff, only the
  lines that carry the change plus the context that places them.
- Another view replaces the sketch only when nothing existed before (show the
  new shape) or when the point is an exchange between components (Mermaid).
- No table of touched files: GitHub already lists them. A table is for facts
  with two dimensions, such as a status code per role.
- **Why**: the need, then only the choices a reviewer would challenge, three
  bullets at most. A merge that cannot be walked back gets one bullet: what is
  irreversible and how far it reaches.
- **How to test**: the commands that actually ran, with their result. A fix
  shows a Before and an After line. A visual change shows screenshots. Group
  the green suites on one line.
- Stacked PR: the first lines name the parent PR, the base branch, and that
  the parent merges first.

## 3. Voice

Load the `write-direct` skill (skill tool, else read
`../write-direct/SKILL.md`) and rewrite the prose of the draft with it, bullets
included, in English: its § English applies. The sketch, commands, routes,
payloads and security warnings stay literal. Use the repo's domain terms
(`GLOSSARY.md`, `CONTEXT.md`) when it has them.

## 4. Check, then open

- 150 words at most, outside code blocks and the repo template. Count our
  sections before you put them in a template:
  `sed '/^ *```/,/^ *```/d' <file> | wc -w`. Over budget, cut in the contract's
  order.
- A reviewer who reads only the opening line and the sketch knows what changed.
- Every name in the sketch exists in the diff, or did before it.
- No `—`, `→`, curly quotes or `…` outside code, tables and quotes.
- Every command under How to test ran in this session or the run it reports.
- Title: conventional, lowercase imperative, like the commit subject
  (`workflow/git-contract.md`).
- Open: `gh pr create --title "<title>" --body-file <file>` (`--draft`,
  `--base <parent>` when stacked). Rewrite: `gh pr edit <N> --body-file <file>`.
- After publishing, run the contract's check:
  `gh pr view <N> --json body -q .body | LC_ALL=C grep -n '[^[:print:][:space:]]'`
  (only hits outside code blocks, tables and quoted output count).

Before each later push, re-read the body against the final diff and fix every
stale claim (contract § Honest status).

Adapted from Matt Pocock's `pr` skill and Dex Horthy's `show-me`: `CREDITS.md`.
