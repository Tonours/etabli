---
status: accepted
date: 2026-12-25
tags: [evals, workflow, tests]
affected_components: [agent-evals, README.md]
---

# Replay agent failures on the real configuration

`agent-evals/` replays failures that come back in the session history. Each scenario rebuilds one situation with synthetic data, runs `claude -p` on the subscription with the rules, hooks, agents and skills that a session really loads, and judges the result with a script. A correction of the instructions ships with the scenario that failed before it.

ADR-0034 dropped the former evals because nothing in the daily loop used them. They graded models against a hashed contract. This suite has one runner without dependencies, no ledger, no score to keep, and its runs have no place in CI. The owner asked for it on 2026-12-24.

## Considered options

- **Paste the rule into a bare prompt.** Rejected: a third of the failures come from an agent definition, its guard or a host file, which such a prompt does not load.
- **Test the hooks alone.** Kept where such tests exist. They do not show what the agent does after a refusal.
- **Call the API.** Rejected: the system prompt and the tools differ from those of Claude Code, and it leaves the subscription.

## Consequences

- Linux only, because the sandbox is bubblewrap.
- CI runs the judges alone, on right and wrong outcomes written by hand (`tests/agent-evals-judges.test.mjs`). A judge that a wrong outcome passes is worse than none.
- One pass over the 17 scenarios costs about 7 dollars at API prices, in ten minutes with four jobs. Nobody runs it without a reason.
- Two runs of one agent differ. Five trials before and after a change are the minimum, and 3 of 5 against 5 of 5 proves little.
- A scenario that `main` already passes stays only as the control of a rule that changed.
- Pi and Codex load the same rules, and nothing here measures them.

**Review date: 2027-03-25.** Remove the suite if no change of instructions used it by then.
