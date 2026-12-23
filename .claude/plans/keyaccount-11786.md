# kosmos#11786: an admin key kept under another email is not shown as this account's

Follow-up from kosmos#11784, which corrects a saved Kosmos+ email naming another account. A key already KEPT under the
wrong email was shown as this computer's key, with its code and entry, and could not be set aside (set-aside covered
only an unreadable key, another company's, or a gone file). Independent of #11784's branch: the check reads the
saved email the route already reads.

## Call
`/api/org/adminkey` treats a key kept for this company whose `adminId` is not the signed-in account's admin id as a
stuck state, like another company's key:
- GET: no key (so its code and entry are not shown or copied), `error: SAY.otherAccount` (with the no-make and member
  forms through `withoutMake`), `aside: true`.
- POST `{ setAside: true }`: allowed from that state (`stuck` now takes the email). The account's own key is still
  refused.
- Only once signed in (`remote.enrolled()`, as the route's email already is): with no email there is nothing to
  compare, and the key shows as before.

`engine/adminkey.js` gains `adminIdOf(email)`, the trim-then-ASCII-lowercase fold `make()` already used (as the
coordinator's `normalize_email`), so the comparison and the key's name cannot drift apart. The page needs no change:
it shows `error` and offers "Set this key aside" from `aside` whenever no key is shown.

## Rejected
- Showing the kept key beside the warning: its entry names another email, and sending it to the admin list would add
  that address as an admin. Hidden, as for another company's key.
- Setting it aside automatically: setting aside is the person's act from the screen everywhere else.

## Not changed
- `signingOpts` (hand-over approvals) still signs with a kept key for this company whatever its email. Whether that key
  can approve is decided by the admin list escrowd keeps, not by this screen.

## Weakest premise
That a saved email differing from the key's adminId means the key is another account's. Since #11784 the saved email
is corrected from the coordinator's standing answer; before that change reaches a computer, a wrong saved email with a
right key would show this line wrongly. Setting aside keeps the key (moved, not deleted), so that case is recoverable.

## Tests
server.adminkey-11786.test.js (6): the account's own key shows with the address in another case and spaces (control);
another email hides the key with the no-make line and offers set-aside; set-aside is refused for the own key and works
for the other; not signed in shows the key as before; the member and with-helper lines; adminIdOf. Mutants: showing the
key anyway fails 2; leaving otherAccount out of asideable fails 3; comparing without the signed-in check fails 1.
