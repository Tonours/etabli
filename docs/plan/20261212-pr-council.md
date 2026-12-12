# Implemented: independent PR council

## Metadata
- Archived: 2026-12-12
- Source plan: `PLAN.md` — independent pull request council
- Source plan SHA-256: `c68152f1b0798bc43ad34da8df004d1533387f5e2e7e43d5fdcd4426ee1c8a11`
- Status: IMPLEMENTED
- Tier: high-risk; review: full
- Commit / branch: a2af07dc on feat/pr-council
- Workflow initiative: pr-council

## Outcome

The work-scope command builds one Git snapshot, sends independent evidence to two readers and checks only reported candidates. Dry runs are the default. A single explicit COMMENT requires a fresh check of the PR, its base branch and the locations on GitHub. No run approves a PR.

## Context

The previous launcher repeated broad reviews. The automatic review client still uses the shared shell helpers. The council now owns its own report and usage ledger.

## Decisions

### Bound the input and the arbitration

Git supplies annotated hunks, a lexical sample of references, conventions and optional linked evidence. Pi traces behavior without the PR rationale. Claude checks intent and tests. A fresh call sees candidate neighborhoods, sampled definitions and no source labels or prior verdict. Shorter prompts and lower requested reasoning effort limit recurring work. Both readers remain mandatory.

### Distinguish evidence from authorization

Only a private, matching full GO report can narrow a later review to a small documentation change. Earlier human or model reports supply context only. A GO means the readers completed the requested scope without a surviving concern. Reviewers still need to check behavior and tests.

## Accepted Drift

- Use the live branch reference for the base tip. An update during review invalidates delivery.
- A deterministic limit on supplemental evidence is visible in the report. An unavailable lookup blocks publication. Missing or gone short-only issue numbers are a limit because ordinary prose can contain such numbers.
- Prefer qualified links and timeline PRs over short mentions. At most five references are inspected. Some punctuation around short references is unsupported.

## Validation Evidence

- `node --test tests/pr-council.test.mjs` passed all ten groups, including cancellation during the final read, oversized samples, delta invalidation and ambiguous writes.
- Shared flow, signals and gates smoke checks passed after restoring process tree cleanup. The Pi suite passed 106 tests.
- Private paired replay compared both readers, the union of their candidates and the confirmed findings. Technical failures and unknowns were kept separate. The compact route reduced measured tokens and latency. It missed known regressions, including changes given GO. Samples and reports stay private.
- The mutation sandbox requires macOS and was unavailable on Linux. Seven targeted mutations in disposable copies failed their tests as expected. The code-quality pass compared neighboring CLI, deployment and review code. Simplification removed unused prompts and orchestration.
- The author used the OpenAI family. Independent plan passes on `18743901` and `3840c2ff` challenged then accepted the plan. Fresh Logic, Spec and Threat reviewers and an independent code-diff adversary used the Claude Agent route with effective `claude-opus-5-5`. Deciding-code tables were complete.
- Base `e2da54ea`. Full rounds T1 `d98bd280` and T2 `91549fef` blocked on cancellation, input limits and base freshness. Corrective D1 `5260a9c0` blocked on ambiguous short links and persistence errors. D2 `aaaea914` closed them with GO WITH NOTES. The final implementation patch digest was `b098979cfbd1ba5840b95918d9db048c779d2a36dd5721594d843309fbec149d`.

## Follow-up State

Keep human review. Dynamic calls and omitted evidence can hide defects. The verifier shares one reader's model family. Verification used simulated GitHub writes. Posting cannot be atomic with the preceding head check. Inspect attempted writes manually before retrying.
