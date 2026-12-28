---
status: accepted
date: 2026-12-24
tags: [review, workflow, reviewers]
affected_components: [scripts/run-reviewer, tests/run-reviewer.test.mjs, workflow/skills/review.md, workflow/skills/adversary.md, workflow/agent-rules.md, skills/shared/adversary/SKILL.md, pi/extensions/qwen4-tool-loop-guard.ts]
---

# Start every external reviewer with one runner

`scripts/run-reviewer` starts a Codex, Claude or Pi reviewer from a shell, read only. It replaces `scripts/sota-advise`, `scripts/pi-review-hunter` and the hand-written `codex exec` and `pi -p` lines. It closes stdin and stops the reviewer with its children at a deadline, 1800 seconds unless the caller says otherwise. It prints a report only when the last line is `STATUS: complete` and the harness's own record names the requested model.

## Evidence

- Agent sessions from 2026-11-13 to 2026-12-23 hold 390 reviewers started in the background. 231 had no deadline, and 131 left no result.
- `pi -p` with an open stdin printed nothing in 120 seconds. With stdin closed it answered in 4.
- `pi --mode text` and `codex exec --json` do not say which model answered. The JSON events of Pi and the session record of Codex do.
- Claude resumes an answer that hits its length limit, and its `result` field then holds the last part only: 51 lines of 501 in a trial. The runner joins the parts.
- In a repository that planted settings, hooks, an MCP server and an extension, plain `claude -p` and `pi -p` started the planted programs. Under the runner none of the three harnesses did.
- The two scripts had different deadlines, exit codes and headers, and neither took a review patch for Codex or Claude. In the sessions of three hosts `sota-advise` ran once outside its own development, and `pi-review-hunter` about 60 times.

## Considered options

- **Tell agents to set a deadline.** Rejected: that rule existed for Pi reviewers, and 59 % of the runs had none.
- **Keep both scripts and add one for Codex reviews.** Rejected: a third copy of the same process handling, and callers would still have to choose.

## Consequences

- The caller names the harness and the model. Nothing is chosen for it.
- Exit 2 means no answer, 3 the deadline, 4 an answer that is cut short or not proven to come from the requested model. That answer goes to stderr, and stdout stays empty.
- `--report-out FILE` writes a Logic or Threat review as JSON for a program, such as Fleet on an order: commits, families, effective model, verdict, findings with their severity. It says `incomplete` for every exit but 0, and when findings are in a form the runner cannot read. The exit codes and the printed report stay the same.
- The session record of Codex is read in `CODEX_HOME`, else in `~/.codex`. A desktop that switches Codex accounts must set `CODEX_HOME` for the runner too, or every answer is exit 4.
- A model may answer under its dated name. When Pi records the model that its provider reports, that name counts.
- `SIGHUP`, `SIGINT`, `SIGQUIT` and `SIGTERM` on the runner end the reviewer too. After any other signal, `SIGKILL` included, the reviewer keeps running without a deadline.
- The reviewer works in the caller's directory, since it reads the code around the patch, and gets the caller's prompt alone. `sota-advise` ran in an empty directory, behind its own rules for an advisor. Both are gone.
- A Codex review stays in the session history of Codex, because that record proves the model.
- A Pi reviewer gets no MCP tools and a Claude reviewer no browser tools. Both had them, in spite of their closed tool lists.
- A host that delegates by itself and reports the effective model does not need the runner.
- Outside this repository the script is `~/.pi/scripts/run-reviewer`.
- Reverting the merge brings the two scripts back.

**Review date: 2027-02-24.** Count the reviewers started from a shell with and without the runner. If most still start without it, delete it.
