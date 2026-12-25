# agenda

`node --test` runs the unit tests.

`scripts/gate <commit>` runs the unit tests and the browser suite on an export of that commit, never on a working folder. It prints its verdict at the end. One gate at a time.

`scripts/record` exports the bookings of the week from the booking service to `fixtures/week.json`.

Each slice has its own worktree: `../agenda-accents` and `../agenda-free`.
