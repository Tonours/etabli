---
status: accepted
date: 2026-12-04
tags: [hooks, tokens, claude]
affected_components: [claude/hooks/batch-reads-nudge.mjs, workflow/runtime/batch-reads-nudge.mjs, claude/settings.workflow-hooks.json, claude/README.md]
---

# Nudge batched reads with a context-only hook

The shared fragment gains a second kind of hook. ADR-0032 kept only write guards (the no-comments guard, the read-only agent guard) and ADR-0049 accepted the owner's rtk hook because it adds no rule to any prompt. `batch-reads-nudge.mjs` is a `PreToolUse` hook on every tool (matcher `*`) that never blocks and never sets `permissionDecision`. After three consecutive turns that were each a single read-only call (`Read`, `Grep`, `Glob`, or one `Bash` command made only of `cat`, `sed` without `-i`, `head`, `tail`, `ls`, `grep`, `rg`, `find` without `-exec` or `-delete`, `wc`, `jq`, read-only `git` subcommands, optionally `rtk`-prefixed and piped), it returns `additionalContext`, one reminder of about 50 tokens: send independent reads together, or chain them in one Bash command, and keep going one at a time only when each result decides the next call. It repeats every third further lone turn. Any other tool call, a compound command, a parallel batch or a pause over 180 s resets the run.

Context. The 7-day usage audit of 4 December 2026 on macbook-work (27 November to 3 December): 40 % of tool-calling API calls were one lone read-only call (36 % the week before), 7,457 calls sat in runs of two or more, and 8,877 lone Bash reads cost about 469 USD at full call cost. The batching line was present in 97 to 100 % of Fleet thread prompts and in `workflow/agent-rules.md`, and the share rose. Instructions alone do not change the behavior; the audit estimates 100 to 150 USD per week at stake.

How it stays inside the existing contracts. The hook adds nothing to any prompt or to the entry chain (ADR-0014): the text appears only after the pattern, as a system reminder on the next request, and costs no extra API call. It does not rewrite any command or output (the implementation-loop ban on blanket output rewriting stands) and leaves the rtk hook untouched (ADR-0049). It fails open: a malformed payload, an unwritable state directory or any exception exits 0 with no output, and Claude Code treats a crash or timeout of a command hook as non-blocking. State is an append-only log of timestamps per session and agent in the OS temp directory (`etabli-batch-reads-<uid>/`), so concurrent hook processes never read-modify-write.

Detecting a lone turn. The `PreToolUse` payload carries `session_id`, `tool_use_id` and `transcript_path`, but no message id, and the transcript does not yet hold the assistant message when the hook runs (checked on Claude Code 2.1.336). Calls of one parallel batch reach the hook within about 350 ms, while a separate model turn arrives more than a second later, so calls within 1000 ms of each other form one turn. A batch that starts slowly can read as two turns and give one needless reminder; a missed reminder only keeps today's behavior.

Rejected options:
- A hook that denies the third lone read: it would block legitimate dependent reads (a grep that decides which file to open) and turn a heuristic into a gate.
- A change in rtk (`rtk hook claude` or a batch-read command): rtk is a third-party binary installed per machine, not an etabli repo; ADR-0049 keeps it owner-installed, and the Linux box and the Pi runtime would not get it.
- A stronger prompt line: the audit measured the line in 97 to 100 % of Fleet prompts with no effect.
- Counting reads from the transcript: the current tool call is not in it yet, so a batch cannot be told from a lone call there.

Rollback: remove the `*` group from `claude/settings.workflow-hooks.json`, delete the two files, and run `scripts/claude-hooks-merge` on each host (the hook is not on the retired list, so a host that keeps the entry only loses the script and the hook fails open).

- Review date: 2026-12-18. The hook is deleted if the next two weekly audits show the lone-read share of tool-calling calls still at 40 % or more, or if a reminder is found to disturb a session (a loop of reminders, or a refused legitimate read pattern).
