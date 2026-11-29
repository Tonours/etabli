# Implemented: reduce the context Établi loads for a task

## Metadata

- Archived: 2026-11-29
- Source plan: `PLAN.md` — workflow token audit
- Source plan SHA-256: `c0a46cd85f6cbb4fae6583c297bda3c3314ac814bf3e56ca01d0a5643e1c430c`
- Status: IMPLEMENTED
- Tier: high-risk; review: full
- Commit / branch: `36d6f3a2` on `perf/workflow-context`
- Workflow initiative: workflow-context

## Outcome

At base `6c18da3b`, the shared entry took 4,402 tokens. It now takes 3,067 on the same tokenizer. The standard path through implementation fell from 10,443 to 7,762. The maintainability skill embedded in a PR council review fell from 2,396 to 462. The [audit](../research/20261129-workflow-token-audit.md) inventories all 18 skills, the shared contracts, optional paths and the exact comparison commands.

## Context and decisions

The council embeds a full standalone skill every time it runs that reviewer. Condensing it benefits both callers. Reuse details and voice examples now load at their triggers. The entry keeps the READY, independence and host gates. A local fact that is cheap to verify can be read directly. Decisions, conventions, recurring incidents and expensive rediscovery still trigger the selected vault.

## Validation evidence

- Both versions returned the expected verdict on both preselected review cases. Sonnet input, including cache reads and creation, fell from 6,585 to 3,403 on this pair. A single run per arm does not estimate billing or defect recall.
- The council smoke compares the installed skill with the bytes supplied to the reviewer. The entry smoke exercises the line and byte ceilings independently. It passed under absolute and relative invocation, including a nonempty `CDPATH`, at 163 lines and 13,533 bytes.
- Contract and scaffold smokes, skill hygiene, the 17 skill hashes and the documented tokenizer comparison passed. The first complete check runs passed 18 core checks and 43 shell and documentation checks.
- Plan adversary challenged missing inventories and the baseline protocol, then cleared the revised plan. The first full diff review found missing obligations. The second confirmed the repairs and requested a bounded follow-up. Fresh Logic and Spec reviews covered that follow-up, and the independent final code-diff adversary returned GO. Deciding-code checks were complete.
- `simplify: clean`. `quality: pass` using code-quality and sibling smokes. `mutation: unavailable` because the write-isolated probe needs macOS sandbox-exec. Deliberately removing the receipt reference and exceeding each entry ceiling were independently rejected.

## Follow-up state

The report records duplicate plan serialization in Durable, overlapping workstation plugin names and the review-frequency measurement due in ADR-0052. The separate Durable implementation and user-installed plugins have their own owners. The reproducible file totals are independent of model routing and prompt-cache prices.
