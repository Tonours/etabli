# Credits

Ported from Affaan Mustafa's ECC (https://github.com/affaan-m/ECC, v2.2.3,
commit `a7c6b4b3`, MIT License, Copyright (c) 2026 Affaan Mustafa).

- `scripts/orch-review.mjs` reimplements the deterministic part of
  `workflows/orch-review.workflow.js`: the security trigger, the findings and
  verdict schemas, the evidence dedup and the fail-closed classification. Its
  review and verify briefs keep that workflow's prompt text, with the diff
  passed by path instead of inline. Stricter than the original: a reply must end with `STATUS: complete`, and a `CHANGES_REQUESTED` with no CRITICAL/HIGH finding fails its dimension.
- `SKILL.md` follows `commands/orch-review.md`, with the `Workflow` tool replaced
  by `reviewer` agents spawned from the session.
- `references/code-reviewer.md`, `references/security-reviewer.md` and
  `references/typescript-reviewer.md` are the bodies of the ECC agents of the
  same names, frontmatter dropped.
