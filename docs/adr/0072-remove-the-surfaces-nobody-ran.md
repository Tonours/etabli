---
status: accepted
date: 2026-12-24
supersedes: [ADR-0005, ADR-0039, ADR-0044, ADR-0063, ADR-0065, ADR-0066, ADR-0067, ADR-0068]
tags: [growth, workflow, pi, local-models, vendor]
affected_components: [scripts, pi/extensions/qwen4-tool-loop-guard.ts, workflow/runtime/model-routing.json, workflow/skills, vendor/sources.tsv, scripts/lib/surfaces.mjs]
---

# Remove the surfaces nobody ran

Remove five surfaces: the per-project workflow scaffold and its deployer, the hybrid mode with a local implementer (runner, dispatcher, router, candidate check, loop classifier), the Gemma orchestration profile, the GLM security audit, and the vendored `codebase-design` and `research` skills. ADR-0035 asks for weekly use. A census of 9,047 agent sessions on four hosts, 2026-11-13 to 2026-12-23, found four of the five far below that bar, and the owner drops the two vendored skills as well.

## Evidence

- Hybrid mode: no launch of the runner or the dispatcher, no router or classifier event in 344 Pi sessions, and four sessions with the candidate check, the last on 2026-12-18. Twelve local-model sessions ran after the router merged and none used it.
- Gemma profile: no launch. Security audit: two launches.
- Scaffold: 11 of 12 project copies on one host were stale. Agents read the workspace before the harness home, so a stale copy overrides the live contract.
- `research` did run 31 times on two hosts. The owner keeps only `grilling` from that source.

## Considered options

- **Wait for the review dates of late January 2027.** Rejected: the hybrid rules sit in the contracts every run reads, and the data since the last merge, five days, already shows sessions that could have used the mode and did not.
- **Refresh the scaffold copies.** Rejected: the contracts linked into each harness home already serve every project.

## Consequences

- Local models stay selectable in Pi. The loop guard still stops a third identical call and a third empty Code Mode result, and no longer calls a classifier.
- The rule of ADR-0065 that keeps non-Claude model names out of work repositories stays, with its guard and tests.
- Cross-family review routes stay for every author family, `qwen` included.
- `scripts/plan-cleanup` runs from `~/.pi/scripts` in a project that does not ship it.
- A deploy now removes a `~/.local/bin` link that points at a script this repo no longer ships. It leaves any other file or link alone.
- Reverting the merge restores everything; run `deploy-agent-workflow --apply` after it.
