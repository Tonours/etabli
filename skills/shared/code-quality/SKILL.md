---
name: code-quality
description: Checks conventions against sibling code. Use for a bounded quality pass, not a deep refactor.
---

# Bounded quality pass

Check convention and pattern fit on the caller's selected patch or paths. In review, use the pinned target from `workflow/skills/review.md` with its staged, unstaged and relevant untracked files where selected. In implementation with no narrower scope, use the cumulative shippable workspace patch. For a change with no language or UI convention surface, report `quality: none`.

1. Select the narrowest exposed project skill for the changed domain. For TypeScript use `codebase-design` on Claude or local siblings on Pi. For CSS start with local components/styles and use an exposed CSS skill when relevant.
2. Check 1–3 sibling implementations. A finding needs the changed file:line, a sibling file:line or applicable skill rule, and a concrete correctness, operability or maintenance impact. Skip issues already enforced by a working linter or formatter.
3. Fix mechanical findings only inside implementation. Report behavior or API changes for a decision. Stay within the diff. If neither practice nor sibling is available, record `quality: unavailable` and stop.
4. Report `quality: <domains> | mechanical fixed: N | findings: N | status: clean|findings|unavailable`. Tests and correctness review retain their own gates.
