---
status: accepted
date: 2026-12-14
tags: [harness, antigravity, skills, deploy]
affected_components: [antigravity/skills.json, scripts/lib/surfaces.mjs, scripts/deploy-agent-workflow, tests/surfaces.test.mjs, docs/symlink-layout.md, docs/adr/0031]
---

# Deploy Antigravity through a skills manifest

Antigravity (`agy`) is in use on the owner's machine, with rules and skills
linked by hand. `scripts/deploy-agent-workflow` now links two files in
`~/.gemini/config`: `AGENTS.md` to `workflow/agent-rules.md`, and `skills.json`
to `antigravity/skills.json`, whose single entry names `~/.claude/skills`. The
deploy already keeps that directory at the active scope, so agy gets the Claude
set with nothing more to reconcile. This is the ADR and deploy block ADR-0031
asks of a new harness.

Per-skill links, as Claude, Pi and Codex have, do not work here. On agy 1.5.30
a skill linked from `~/.gemini/config/skills` is listed, then its `SKILL.md`
read is refused: "Matches hardcoded system protection boundary rule". The same
links were readable on 1.5.25. Links outside `~/.gemini` are still followed.

## Considered Options

- **One linked manifest naming `~/.claude/skills` (chosen).** Two links, no
  generated content.
- **Catalog entries merged into the user's `skills.json`.** Built first and
  dropped: co-owning the file meant merging, backups, schema checks and link
  pruning, and two reviews kept finding ways to lose user data.
- **Copies in `~/.gemini/config/skills`.** Readable, but stale after each pull.

## Consequences

- agy also loads the personal skills found in `~/.claude/skills`.
- The deploy only creates these two links, where nothing exists. It never
  writes, moves or replaces what it finds: a personal `skills.json` passes when
  its entries name `~/.claude/skills`, an `AGENTS.md` when it leads to the
  shared rules, and anything else is reported unresolved with the remedy. After
  moving the checkout, remove the two dangling links and deploy again.
- A link on the way to `~/.gemini/config` is reported and nothing is written,
  since it could lead into another runtime's directory. Accepted limit: if that
  directory is swapped for a link while the deploy runs, the two links are
  created at its target. Nothing is overwritten there.
- These guarantees cover the Antigravity links only. If `~/.codex` points at
  `~/.gemini/config`, the Codex links still follow their own move-aside rule
  there, as before this ADR.
- A host without `~/.gemini/config` is skipped, and nothing is created.
- `~/.gemini/config/skills` is not managed. Old links there are harmless: agy
  read the manifest's copy when both were present.
- `workflow/` is not linked there: agy protects that directory, and the shared
  rules already resolve `~/.claude/workflow/`.
- agy gets no Etabli hooks, so Claude's write guards are only rules there.
- Review date: 2027-03-14. Count agy conversations that load a catalog skill;
  with none, delete the block, its tests and this ADR.
