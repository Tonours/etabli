# Implemented: an additive JSON API plan proves its wire contract

## Metadata
- Archived: 2026-12-30
- Source plan: `PLAN.md` — prove additive JSON API changes at the wire
- Source plan SHA-256: `83d2b6da91236f4406a70ea3344d23c3a3138b81bc2f26a5f428e5e765c65821`
- Status: IMPLEMENTED
- Tier: standard; review: single
- Commit: 593e1310
- Workflow initiative: none

## Outcome
- `workflow/skills/plan-loop.md` § Additive JSON API changes applies when an order adds an optional field or a newly accepted value to JSON that one program sends to another. The plan names the wire contract, picks its cases, runs them through the real consumer or producer, checks what the schema claims against the code that enforces it, and reruns the affected proofs after a review fix.
- `tests/workflow-contract-coverage-smoke.sh` pins each requirement.
- After the pull request review, `/hybrid` drafts from the whole planning contract. It named § Slice design only, and `run-hybrid --from-plan` skips the planner that receives the full contract.

## Decisions
### A section of the planning contract
- Choice: a conditional section called from step 3, like CLI argument parsing.
- Rejected options: a separate file, which a planner may not open; a permanent fixture or agent eval, a new surface without a proven weekly use.

### Mixed entries are spelled out
- Context: with the first wording, one plan of three put `null` next to a valid label but tested an empty label only on its own.
- Choice: ask for one payload per kind that puts such an entry next to valid ones, an empty entry included.

## Validation Evidence
The order did not name the original revisions, and a search of recent pull requests and commits found none. The replay is synthetic and outside the repository: a renderer that receives chart JSON over HTTP, a reporter that sends it, and a schema that says labels over 24 characters are rejected before sending while the validator checks types only.

| Payload sent over HTTP | Revision A: drops empty labels, so later ones shift | Revision B: expects labels | Corrected |
| --- | --- | --- | --- |
| All labels valid | pass | pass | pass |
| Empty and valid labels mixed | fail | pass | pass |
| Numeric values, labels absent | pass | fail | pass |

Claude Sonnet 5.6 planned each order three times per contract, with no hint about the cases:

| In the plan's checks | Previous contract | New contract |
| --- | --- | --- |
| Consumer: a payload that explicitly mixes empty and valid labels, over HTTP | 0 of 3 | 3 of 3 |
| Consumer: values without labels, over HTTP | 2 of 3 | 3 of 3 |
| Producer: the schema's length limit compared with the validator | 3 of 3 | 3 of 3 |

- Review, two rounds, `gpt-6.2-sol`. Round 1: one medium finding, fixed (values accepted before). Round 2: two medium findings, fixed (older supported versions, large value domains), and one low, left.
- The replay ran before the two fixes of round 2.

## Follow-up State
- Remaining risks: the sample is small and synthetic. The previous contract already led to the schema check, so no gain is observed there.
- Left from review: no program checks that a READY plan holds this section's evidence. The same is true of CLI argument parsing.
