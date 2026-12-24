---
status: superseded by ADR-0073
date: 2026-12-09
superseded_by: ADR-0073
tags: [hooks, guards, claude, read-only-agents]
affected_components: [claude/hooks/read-only-agent-guard.mjs, workflow/runtime/read-only-bash.mjs, workflow/runtime/batch-reads-nudge.mjs, durable/src/guards.ts, claude/README.md]
---

# Accept print-only reads in the read-only agent guard

The read-only agent guard (`claude/hooks/read-only-agent-guard.mjs` over `workflow/runtime/read-only-bash.mjs`) accepts four closed forms it refused since the robustness lots of 2026-10-23 (`docs/plan/20261023-robustness-lots.md`: `awk`, `sed` and `sort` denied outright). `sed -n N,Mp` or `sed -n Np` passes with a bare, single- or double-quoted literal script and operands drawn from letters, digits and `_ . / @ + -` that do not start with `-`, checked on the raw segment text. `sort` passes with no operand and only argument-free flag clusters among `bdfghinrsuVM`. The unquoted words `2>&1` and `2>/dev/null` pass after a segment's command word, with an unescaped space or tab before them and a space, a tab, a segment operator or the end after; the splitter drops them before `&` and `>` refuse the segment, and a segment of redirect words alone stays refused (zsh would run `$NULLCMD`). At command start only, the hook reads `rtk proxy <cmd>` and `rtk bypass <cmd>` as `<cmd>` when spaces or tabs alone separate the words and `<cmd>` does not start with `-`, decided without the plain `git fetch` exception. Everything else stays refused: other `sed` programs and options (GNU `sed` reads options after operands, so `sed -n 1p f -i` rewrites `f`), `$` addresses, quoted, glob or `~` operands, `sort -k`, `-t`, `-o` and any operand, file redirects, `awk`, and the rtk shapes `ab88bc72` refused (`rtk grep|rg|find|diff`, rtk after `&&`, `;` or `|`). The module also refuses any command holding a blank other than space, tab or newline, since bash and zsh keep it inside a word, and the hook's `rtk git|gh|ls|wc` rewrite now consumes spaces and tabs only. The batch-reads nudge drops the `sed` print pattern ADR-0055 gave it and inherits the module's forms.

Context. Replaying 45 days of recorded refusals on three hosts, the guard refused 3,447 of the 10,214 Bash calls (33.7 %) in the transcripts holding a refusal, each a lost round trip for `reviewer`, `adversary` or `scout`; the four forms lift an estimated 70 % of them. rtk 1.2.0 and 1.2.1 execute `proxy` and `bypass` argv without a shell on the three hosts; a lone argument is re-tokenized, still without a shell, and the module already refuses a first word that is not a bare command name. rtk records each call in its usage database, by default outside the tree, as the accepted `rtk git|gh|ls|wc` forms already do.

Rejected options: prompt-only guidance (each reviewer starts fresh and nothing enforces it); worktree isolation for reviewers (it would stop guarding push, `gh` and the network); parsing the `sed` command language or `sort`'s option set (an open grammar); dropping `Grep` and `Glob` from the agents' `tools:` lines (the cause of the missing tools is unknown).

Accepted risk (owner decision, 2026-12-09): `sort` spills a large input to the inherited `TMPDIR`, which the guard cannot set; the file is created and unlinked there. `TMPDIR` lies outside every sampled checkout today.

Rollback: revert the commit; the read-only matrix of `tests/claude-hooks-smoke.sh` keeps each form's refuse neighbors.
