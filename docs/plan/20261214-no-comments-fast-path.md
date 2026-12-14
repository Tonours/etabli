# Implemented: skip scans for marker-free clike edits

## Metadata
- Archived: 2026-12-14
- Source plan: `PLAN.md`
- Source plan SHA-256: `a055f137840c21c66a39cf3af13503a6590e574622f221bf9ac26b8e170df716`
- Status: IMPLEMENTED
- Tier: high-risk; review: full
- Base: `16098775` on `main`

## Outcome
`addedCommentLines` skips both scans when the next clike string contains
neither `//` nor `/*`. Those are the only openings the lexer recognizes for
that family. The previous text can only subtract comments. Checking the
resulting text rather than the edit fragment keeps split markers visible.
Other families and non-string inputs still take the original path.

## Validation
- The guard matches the measured candidate byte for byte (SHA-256
  `bade3e08c6ba3e3346dadb6f5059cce0aa94d2b4a6b1546f8274e6eb54f946a4`).
  All 129 decisions matched the baseline. Median time for 43 edits in one
  Node process went from 74.96 to 56.87 ms over nine paired runs. This
  measures guard time, not a whole session.
- `bun test pi/extensions/__tests__/no-comments-extension.test.ts`: 37 passed.
  `bash tests/claude-hooks-smoke.sh`, `(cd pi && bun run typecheck)` and
  `git diff --check` passed.
- Plan adversary READY. Both low notes adopted: exercise Claude and test null
  replacement text. T1 isolated Logic and Spec, then code adversary: GO, no
  findings, deciding code complete. All reviews ran on `claude-opus-5-5`.
  Simplify and quality checks clean.
- Mutation: unavailable (Linux lacks `sandbox-exec`). In isolated checks,
  removing either marker test or the family restriction lost a detection
  for `//`, `/*` or Python `#` respectively. No live deployment tested.
