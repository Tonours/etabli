Read-only mapping for a plan that will remove the Pi surface from this repository and keep the others.

Included: every file that exists only for Pi, every shared file with a Pi branch (scripts, workflow contracts, skills, tests, settings), how each of them is deployed and checked, and which tests would fail when it goes. Excluded: `vendor/`, `docs/`.

Give file:line for each branch. In **Change surface**, number the files in the order in which they can go. In **Risks and unknowns**, give what would silently stop working for Claude or Codex, with its file:line.
