---
name: thermo-nuclear-code-quality-review
description: Audits structural complexity, boundaries and oversized files. Use for a thermonuclear maintainability review, not quick checks.
---

# Thermo-nuclear code quality review

Review the branch diff for structural regressions and missed opportunities to simplify the implementation while preserving behavior. Read the surrounding owner, callers and existing helpers. Be direct about the most consequential change a maintainer could make.

## Inspect the changed design

- **Structure and branching.** Look for a change to the state model or ownership boundary that deletes whole modes, flags, helpers or scattered special cases. Prefer a simpler default over moving the same branches behind a new abstraction.
- **Contracts and types.** Trace silent fallbacks, casts, unnecessary optionality, `any`, `unknown` and loosely shaped objects to the invariant they obscure. Suggest the narrowest explicit boundary that expresses it.
- **Ownership and reuse.** Flag feature logic leaking into shared paths, repeated code, identity wrappers and bespoke replacements for canonical utilities. Name the layer or existing helper that should own the behavior.
- **Decomposition.** Check whether the PR pushes a file from below 1,000 lines to above it. Ask for a cohesive split unless the organization and a compelling structural reason justify the crossing. Evaluate cohesion and coupling even below the threshold.
- **Orchestration.** Check whether related writes can leave partial state or independent work is needlessly serialized. Propose atomic updates or parallel execution when they make the flow simpler and preserve ordering requirements.

## Report

Lead with structural regressions, then missed simplifications, new branches, type boundaries, file size, modularity and legibility. Give a few high-conviction findings. Name the changed code, its consequence and the smallest behavior-preserving remedy.

Apply `workflow/review-rubric.md`. A blocker requires a concrete correctness or operability failure: input or state, decisive code and wrong outcome. Try to refute it through a caller, validator or type. A file crossing 1,000 lines, naming or a cleaner design alone belongs in **Consider**, with its maintenance cost. For a concrete unresolved failure, use **Open questions** with potential severity, missing evidence and next check. The lead owns the verdict.
