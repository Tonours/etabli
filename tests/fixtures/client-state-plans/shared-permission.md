# Share the cached "can edit" answer between the list and the drawer
- Status: READY
- Branch: feat/shared-permission
- Last revised: 2026-12-31

## Goal and scope
The list and the drawer read one cached permission answer instead of asking twice. Out: the server's decision. Route plan-implement, role parent, stop at the open PR.

## Steps
1. `src/permissions.js`: add `getPermission(user, collection, id)` with a shared cache. Check: `node --test test/permissions.test.js`. Status: pending.
2. `src/list.js`, `src/drawer.js`: read it. Check: `node --test test/views.test.js`. Status: pending.

## Checks
- Open the list, then the drawer on one row: one request, and both show the same "Edit" button. Must catch a second request.

### Client-side state
| State | the subject changes | the same subject is refreshed | the user or session changes | a request is pending, is retried, or fails | only part of a batched request fails | an older request answers after a newer one | the item moves to another view, or changes type |
| --- | --- | --- | --- | --- | --- | --- | --- |
| cached answer | another record: its own entry, test `asks for another record`<br>same id, other collection: its own entry, test `separates collections`<br>`1` then `"1"`: the same entry, test `shares a retyped id`<br>empty id: refused, no request, test `refuses an empty id` | asked again, old answer kept meanwhile, test `asks again on refresh` | cache emptied, test `forgets the previous user` | pending: "Edit" disabled, test `disables edit while pending`<br>retried: one request for both views, test `retries once`<br>fails: not cached, test `does not cache a failure` | the failed rows are asked again, the others kept, test `keeps the rows that answered` | dropped, test `ignores a late answer` | both views read the same entry, test `list and drawer agree`<br>n/a: a record keeps its collection |

Failures, from `src/errors.js:12`:
- temporary: "Edit" stays disabled with a retry, the typed draft is kept.
- refusal: "Edit" is hidden, the typed draft is kept read-only.
- invalid: an error replaces the button, the typed draft is kept.
- unknown: same as temporary, and reported.

After a finding: § Client-side state

## Risks and decisions
None.
