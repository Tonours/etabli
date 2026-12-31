# Add a collapsible "Details" section to the record drawer
- Status: READY
- Branch: feat/drawer-details
- Last revised: 2026-12-31

## Goal and scope
The user folds and unfolds "Details" in the drawer. The drawer stays mounted and is reused from one record to the next. Out: the other sections. Route plan-implement, role parent, stop at the open PR.

## Steps
1. `src/drawer.js`: add the `open` toggle to `Drawer` and render the section. Check: `node --test test/drawer.test.js`. Status: pending.

## Checks
- Click on "Details" in the rendered drawer: the section folds, and unfolds on a second click. Must catch a toggle that never folds.

### Client-side state
| State | the subject changes | the same subject is refreshed | the user or session changes | a request is pending, is retried, or fails | only part of a batched request fails | an older request answers after a newer one | the item moves to another view, or changes type |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `open` | another record: opens unfolded, test `resets for another record`<br>same id, other collection: unfolded, test `resets for the same id in another collection`<br>`1` then `"1"`: the same record, stays folded, test `keeps the fold when the id is retyped`<br>empty id: no section, test `renders no section without an id` | stays folded, test `keeps the fold on refresh` | n/a: the drawer unmounts at logout | n/a: no request<br>n/a: no request<br>n/a: no request | n/a: no request | n/a: no request | n/a: the drawer is the only view<br>n/a: a record has no type of its own |

Failures: n/a, the toggle sends no request.

After a finding: § Client-side state

## Risks and decisions
None.
