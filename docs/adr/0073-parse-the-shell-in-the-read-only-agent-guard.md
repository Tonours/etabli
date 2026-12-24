---
status: accepted
date: 2026-12-24
supersedes: [ADR-0056]
tags: [hooks, guards, claude, read-only-agents]
affected_components: [claude/hooks/read-only-agent-guard.mjs, workflow/runtime/read-only-bash.mjs, tests/read-only-bash.test.mjs, claude/README.md]
---

# Parse the shell in the read-only agent guard

The read-only agent guard reads a Bash command with a small shell parser instead of the closed forms of ADR-0056. Programs stay allowed by name. Around them the parser accepts lists, pipes, `for` loops, variables, `$(...)`, `<(...)`, globs, `< file` and redirections to `/dev/null`, as long as every command inside only reads. It refuses the rest: `if`, `while`, subshells, functions, here-docs, background jobs, other redirections, unlisted programs, and anything it cannot read.

The list gains only what refused reads used: `awk`, `cmp`, `date`, `du`, `fd`, `paste`, `readlink`, `realpath`, `xargs` before a program without a harmful option, `rtk recall`, and for Git `cat-file`, `check-ignore`, `rev-list`, `branch --contains`, `--no-pager` and `--no-replace-objects`.

## Evidence

- Between 2026-11-23 and 2026-12-23, two hosts recorded 1,172 complete commands that the guard refused. 947 of them only read, and each one cost a review agent a round trip. 162 of the 947 came after the forms of ADR-0056 went live.
- Replayed on the parser, 919 of the 947 reads pass, 147 of the 162 recent ones. No accepted command writes, apart from the plain `git fetch` that already passed.
- Those reads combine forms: a loop around a pipe, with a variable in a path. Closed forms do not combine.
- Of the 53,586 different Bash commands recorded on one host, for all agents, the closed forms accept 21,978. The parser accepts these and 8,033 more, none of which starts a program outside the list.

## Considered options

- **Add closed forms to the old splitter.** Rejected: each new form has to be checked against all the others, and four forms had left 162 reads refused in twelve days.
- **Use a published shell parser.** Rejected: the hook would need a dependency on every host, and a syntax tree does not say which values can hide an option.
- **Run the agents in a sandbox.** Rejected, as in ADR-0056: it does not stop a push, a `gh` write or the network.

## Consequences

- A variable has a one-letter name and is set in the same command. Longer names include the special variables of the shell, some of which run code when they are set. A variable from the environment may hold a secret.
- The parser follows what a value can become. A value that may start with a dash, or turn into several words, does not reach a program that has a harmful option.
- A variable set after `&&`, in a loop or in a substitution may be unset later on, and a missing word shifts the next ones: `awk -F $F a b` then runs `b`. Without quotes, such a variable is refused before a Git subcommand and in the options of `awk`. It is refused everywhere when the environment holds the same name, since the old value would come back.
- `sed` passes with `p`, `d`, `q` and `s`, `awk` without output redirection, `system`, `getline` or the environment, `sort` with operands and `-k` or `-t`. Any `>` or lone `|` after the first `print` of an `awk` program counts as a redirection, so `print ($1 > 0)` is refused.
- `jq` takes no `include` or `import`: a module of the repository can print the environment. The forms of ADR-0056 let it pass.
- On a zsh host, `$x:path` is refused, since zsh reads some letters after the colon as an edit of the value. `${x}:path` passes everywhere.
- `find -rm` is refused: the `find` that Claude Code ships deletes with it.
- The risk accepted in ADR-0056 stays: `sort` may spill a large input to `TMPDIR`.
- Reverting the merge brings back the forms of ADR-0056.
