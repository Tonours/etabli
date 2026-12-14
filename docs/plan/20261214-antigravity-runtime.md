# Implemented: Deploy Antigravity as a managed runtime

## Metadata
- Archived: 2026-12-14
- Source plan: `PLAN.md` — Deploy Antigravity (agy) as a managed runtime
- Source plan SHA-256: `6b9011c218d3c75c9e449f49934f99430c1e681a136d675c219c04cadcb8c28c`
- Status: IMPLEMENTED
- Tier: high-risk; review: full
- Commit / branch: `feat/antigravity-runtime`
- Workflow initiative: none

## Outcome
- `deploy-agent-workflow` links `~/.gemini/config/AGENTS.md` to the shared rules and `~/.gemini/config/skills.json` to `antigravity/skills.json`, whose one entry names `~/.claude/skills`. `--check` reports drift.

## Context
- agy 1.5.30 lists a skill symlinked in `~/.gemini/config/skills`, then refuses to read it ("Matches hardcoded system protection boundary rule"). The same links were readable on 1.5.25.
- agy follows links outside `~/.gemini`, so `~/.claude/skills` works as a manifest entry.

## Decisions
### One linked manifest instead of generated entries
- Context: the first version merged catalog entries into the user's `skills.json` and pruned old links.
- Choice: one tracked file naming a directory the deploy already maintains.
- Rejected options: the merge (two reviews kept finding ways to lose user data), copies (stale after a pull), per-skill links (refused by agy).
- Consequences: agy also loads the personal skills in `~/.claude/skills`.

### Create-only links
- Context: `ensureLink` replaces or moves aside what it finds, with a race on the backup name.
- Choice: create a link where nothing exists, otherwise accept or report.
- Consequences: after moving the checkout, the two dangling links are removed by hand.

## Accepted Drift
- Original plan/spec: standard tier, one review.
- Implemented reality: raised to high-risk after two BLOCK verdicts, and the design was replaced.
- Why accepted: the owner authorized one extra tour, then chose to publish after the last fold without another review.

## Validation Evidence
- `node --test tests/surfaces.test.mjs`: 104 pass, 0 fail; 17 of 18 hand-made mutants killed, the survivor justified in the plan.
- `scripts/verify-agentic-infra core`: 17/17, with `TMPDIR` outside `/tmp` because a stray `/tmp/.git` on the host breaks one Pi test.
- Live agy 1.5.30 on a config deployed by this branch: adr, grilling and security-audit read at `~/.claude/skills/<name>/SKILL.md`.
- Reviews: five rounds (eight passes) by gpt-6.2-sol and gpt-6.3-astra, models read from the Codex session records. The plan pass returned CHALLENGED and every code pass BLOCK. The last tour confirmed the five earlier defects fixed. Its own findings were then folded, with no independent review of that last fold.
- mutation probe: unavailable (needs the macOS sandbox).

## Follow-up State
- Remaining risks: if `~/.gemini/config` is swapped for a link during a deploy, the two links land at its target; nothing is overwritten.
- Parking lot: `backupPath` in `scripts/lib/surfaces.mjs` lets two deploys in the same second pick the same backup name on the Claude, Pi and Codex surfaces.
- Next links: ADR-0062.
