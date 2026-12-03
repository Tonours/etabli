# Implemented: refresh the active workflow model routes

## Metadata

- Archived: 2026-12-03
- Source plan: `PLAN.md`
- Source plan SHA-256: `d4b479987423afbe2900a6126877a350ea033cc6dd5e7635162919b93201cb3b`
- Status: IMPLEMENTED
- Tier: high-risk; review: full
- Commit / branch: `f567f2e1` on `chore/workflow-model-refresh`, base `a3b9b9e5`

## Outcome

The shared routes, adversary pool, Pi settings and defensive audit launcher now select GLM-5.4 and GPT-6.2 Sol where the full predecessors were active. The native Durable catalog resolves both new model refs and keeps the previous refs loadable for existing runs. Pi removes the former exact managed default and keeps Flash and custom choices. The [model assessment](../research/20261203-etabli-modeles-par-role.md) records the remaining roles and the evidence for testing Astra 6.2 as an escalation.

## Decisions

- Pin `pi-ai` 1.7.0 in Durable and override the same transitive dependency. The 1.5.2 catalog lacked both new IDs. There is one installed pi-ai version, with nested schema and telemetry dependencies separate from the 1.5.2 harness.
- Use the existing exact retired-model mechanism for Pi. The change needs no new migration code.
- Raise the existing Pi `minimatch` and `ws` overrides in `d1c5762c`. The unmodified base reproduced the same three advisories. The full Pi group cleared after the two changes.

## Validation Evidence

- `scripts/verify-agentic-infra shell-docs` — 43/43 checks. The Council hangup smoke passed on the final run after an intermittent failed attempt.
- `scripts/verify-agentic-infra pi` — 5/5, 177 tests, zero audit findings across 140 packages.
- `scripts/verify-agentic-infra durable` — 2/2, 358 tests. Catalog and route checks run without live credentials.
- Frozen Bun installs passed for Pi and Durable. Negative probes rejected the stale pool and launcher default, and showed the retired default and selection survive when the retirement entry is removed.
- `mutation: unavailable (Linux has no sandbox-exec)`. `simplify: clean`. The TypeScript, Bash and JSON convention pass was clean.
- Plan adversary used observed Claude Opus 5.5 on the exact plan hashes. The first pass blocked on missing native model IDs. Pass `f56adbea9af20815a2d97b1eaf1a5efc1e99d15dee923eb1074d7845c19e8efb` was CHALLENGED. The amended plan `523aa9cbc179f371406eac9d2201268a532f6d9494ad8b5f970458a8bbdca3c6` and audit-gate delta `594fe606fea9ba620bfe029c46eac94fec0e80564f9cf9246e13ea62c7662528` both passed READY.
- Final T1 pinned the full patch at `419cceaf2bdede342cbe93aec7f5a491cdbc08a8d68be3d53580b5a8ff08dfd7`. Claude Sonnet 5.5 Logic returned GO with complete deciding-code rows, and a fresh Sonnet Spec pass completed. Claude Opus 5.5 returned GO WITH NOTES as the effective cross-family code adversary. The committed patch matches after normalizing Git prefixes. The completed review was recorded privately for Council phase A reuse.

## Historical Replay

The recorded cases were reconstructed from their Git snapshots. The original archived replay bytes were unavailable. The same pinned patch and Logic hunter template were used for each replacement route. The control checks the known corrected defect.

| Case | GPT-6.2 Sol high via Codex | GLM-5.4 via Pi |
| --- | --- | --- |
| A | Miss, 691 s | Two 600 s timeouts |
| B | Hit, 515 s | Two 600 s timeouts |
| C | Miss, 465 s | Two 600 s timeouts |
| D | Target defect absent, 513 s | Two 600 s timeouts |

`replay: unavailable (Pi GLM-5.4 had no complete response after one retry per case)`. Sol finished each case with `STATUS: complete`. These are descriptive results from this corpus and runner configuration.

## Follow-up State

- Real Durable provider calls and subscription usage remain unverified. The provider catalogs, typechecks and simulated end-to-end paths passed.
- Pi's GLM override retains the earlier local metadata convention, which carries no provider prices for cost telemetry. The research assessment records public prices and the quota distinction.
