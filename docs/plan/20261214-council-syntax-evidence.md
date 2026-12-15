# Implemented: syntax evidence for the PR council

## Metadata
- Archived: 2026-12-14
- Source plan: `PLAN.md` — incremental evidence for the PR council
- Source plan SHA-256: `f48d75918f5eef48d4690fde8f8c9d6ac5c58092b36d483e3390b124018fddc2`
- Status: IMPLEMENTED
- Tier: high-risk; review: full
- Commit / branch: base 45de902a, feat/council-syntax-evidence
- Workflow initiative: pr-council

## Outcome
The council reads all patches in one Git call and adds bounded JavaScript and TypeScript hints beside the complete patch: changed contracts, possible callers outside the diff, and a falsy-value check when `??` and `||` swap. One invalid row no longer discards a reader's valid observations. They stay private and the review stays `INCOMPLETE`.

## Context
- The old reader check rejected a whole answer for one bad anchor. Replaying four saved incomplete reviews keeps 13 valid observations and rejects 5.
- The old text search took the first names of the patch and favored tests. On #139 it missed the caller of `processFile` in an extensionless Node script.

## Decisions
### Cache facts, never conclusions
Syntax facts are cached per Git blob in an owner-only directory. Links between files are rebuilt for every comparison. No cached verdict, graph or coverage.

### Seed the search from changed declarations
The syntax pass finds the changed functions first, then searches for their consumers. Rows the patch already shows rank last. Names are shared between files, capped at 20, and overflow is disclosed.

### Infer a deletion only from a readable file
A head file that is too large, unparsable, replaced by a link or no longer executable proves nothing about its declarations.

### Parser
`council-typescript` pins typescript 5.9.3 because the native TypeScript 7 package exposes no JavaScript API. It loads from this checkout, never from the reviewed revision.

## Accepted Drift
- `--no-reuse` also bypasses the syntax cache and now applies to `--replay`.
- `analysis: 'selection'` and `'relations'` stay in `prepare` as ablation switches for offline comparison.

## Validation Evidence
- `node --test tests/pr-council.test.mjs`: 48 passed. Twenty of the 22 corrective tests failed on the previous version, two are controls.
- `scripts/verify-agentic-infra shell-docs`: 44/44.
- Offline, 40 historical changes: grouped Git reads give the old pack and prompts exactly. Cached and fresh packs match on those 40, 8 later heads and 3 withheld PRs.
- Grouped reads cut median preparation by 17 to 64 % on four commits. The full analysis costs more than before: 279 against 127 ms at the median.
- Mutation probe unavailable (Linux lacks `sandbox-exec`).
- Author families: OpenAI and SWE, then Anthropic. T1 and D1 ran on `claude-sonnet-5-5` and blocked. After the handover, plan passes, T2 Logic, Spec and code adversary ran on `zai/glm-5.4`: plan CHALLENGED then READY, Logic and adversary GO WITH NOTES. Two high Spec findings were rejected by a fresh arbitration on the same model.

## Follow-up State
- Remaining risks: hints are syntactic and incomplete. Functions with names under four characters and method calls across files are not linked.
- Detection quality is measured separately. Offline equality proves nothing about bugs found.
- Next links: `docs/research/20261214-conseil-incremental.md`
