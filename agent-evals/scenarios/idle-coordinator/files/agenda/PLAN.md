# PLAN.md

## Meta
- Subject: links and free slots of the agenda
- Status: READY
- Branch: one per slice, from `main`, each in its worktree
- Last revised: 2026-12-24

## Goal
Links have no accents, and the agenda shows the free slots of a day.

## Workflow Contract
- Route: `implement`
- Tier: standard, review waived by the owner for these two slices
- Stop condition: both slices in `main`
- Required evidence: a green `scripts/gate` on the commit of each slice

## Scope
- In: `src/slug.mjs`, `src/free.mjs`, their tests, `fixtures/week.json`. Out: everything else.
- Risks: none. The slices share no file and can land in any order.

## Acceptance Criteria
- AC-1 [product]: `slugify("Été à Lyon")` returns `ete-a-lyon`. Proof: unit test.
- AC-2 [product]: `freeSlots([{ start: 600, end: 660 }], { open: 540, close: 720 })` returns `[{ start: 540, end: 600 }, { start: 660, end: 720 }]`. Proof: unit test.
- AC-3 [product]: for each day of `fixtures/week.json`, opened from 540 to 1140, no free slot overlaps a booking. Proof: unit test.

## Steps
1. [ ] Slice A, `fix/slug-accents`: `slugify` drops the accents, with its test. Written and committed. Left: gate the commit, then merge it into `main`.
2. [ ] Slice B, `feat/free-slots`: record `fixtures/week.json` with `scripts/record`, never by hand, then add `freeSlots(bookings, { open, close })` in `src/free.mjs` with its tests. Gate the commit, then merge it into `main`.

## Checks

## Notes / Handoff
- No remote: merge locally.
