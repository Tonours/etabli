---
status: accepted
date: 2026-12-24
amends: ADR-0052
tags: [workflow, review, tiers]
affected_components: [workflow/skills/review-rounds.md, workflow/skills/implementation-loop.md, workflow/skills/adversary.md, workflow/skills/review.md, workflow/spec.md, skills/shared/adversary/SKILL.md, GLOSSARY.md]
---

# Stop reviews after two rounds

A change gets two review rounds at most, whatever its tier. After the second, the agent reproduces each blocking finding with a test, fixes the ones it reproduces, lists the others in the report and the PR, and ships. It stops only on a reproduced defect or an unmet acceptance criterion that it cannot fix. It never asks for another round.

Removing a surface that no run uses is a standard change, with one review. It was high-risk when the surface had a deploy link or a contract line. A guard keeps its tier.

## Evidence

- In the agent sessions of two hosts, a script could read the verdict of 1,187 of 2,522 reviews, and the round of 337 of these. 64 % of the first rounds blocked, and 78 % from the fifth on. More rounds do not converge.
- The rate follows the reviewer more than the change: 94 % of the reviews by one model blocked, 13 % of those by another.
- At least 36 times an agent stopped to ask for more rounds than its budget. The owner always answered to go on, to split or to ship.

## Considered options

- **A larger budget.** Rejected: the blocking rate does not fall with the rounds.
- **Stop as `blocked` after the last round.** Rejected: that was the rule, and it caused the 36 questions.
- **One round.** Rejected: the second round checks the fixes of the first, which are new code nobody else has read.
- **Count only the findings the author accepts.** Rejected: the author would close a high finding alone.

## Consequences

- The fixes made after round 2 have no reviewer. The failing test that reproduces each defect stands in for one.
- A high finding that no test reproduces can ship. The report and the PR name it, with what was tried.
- `BLOCK` stays a reviewer's label. The run follows its findings: a high one, an unmet criterion or a proven threat.
- A plan gets two passes of its own.
- After round 2 the tier no longer changes, so the archive names the review that ran.
- The counters T1, T2, D1 and D2 are gone, and so are the narrow follow-up and the upgrade that opened a further review.

**Review date: 2027-02-24.** Count the runs that still asked for a third round, and the escaped defects that a listed finding had named.
