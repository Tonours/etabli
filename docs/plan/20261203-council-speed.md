# Implemented: faster council phase A

## Metadata

- Archived: 2026-12-03
- Source plan: `PLAN.md`
- Source plan SHA-256: `bdcd1c313d48dbd8c63c2b98708985e6525bcf728a691012c0f6c50d15c98b1d`
- Status: IMPLEMENTED
- Tier: standard; review: single
- Commit / branch: `8d875cc1` on `chore/council-speed`

## Outcome

The council's phase A no longer waits on a slow codex pass. Codex skips the
startup reads that its global `AGENTS.md` triggers and reads each file once.
It also has its own 600 s cap (`PR_COUNCIL_CODEX_TIMEOUT`) instead of the 45 min
pass timeout. Linked PR discovery runs during phase A instead of after it. The
validator, its prompt and how it is invoked are unchanged.

## Decisions

- Phase B does not start during phase A: that would change when the gate reads
  its inputs, and once codex is faster it would save under 2 min.
- `validator_checkout` stays serial, since it takes about 5 s.
- A capped codex takes the existing degraded path: same-family label, the
  validator still runs.

## Evidence

- One real council on the work Mac: codex 6.1-sol xhigh took 452 s, and the
  Claude passes took 66 s and 91 s. Codex was the slowest phase A pass in every
  complete run in the usage log (274-484 s).
- Probe on the same head with 6.2-sol high: 217 s with the old prompt, 129 s
  with the new paragraph (6 shell calls instead of 16, 32k tokens instead of
  74k). It kept the same main defects.
- `bash tests/pr-review-flow-smoke.sh`: 388 ok. Reverting the three script
  files fails the prompt, cap (4 cases) and overlap checks.
- Review: same-family Logic reviewer, GO WITH NOTES. Two low notes were kept:
  an in-flight linked `gh` call can be orphaned for at most 20 s on an early
  exit, and the cleanup kill has no test.
- Pending: the first real council after the Mac update should log
  `timing codex` under 250 s.
