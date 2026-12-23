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

## Also changed
- `/api/org/handovers` uses the key only when it is not another email's (`adminkey.otherAccount`, the same check), so
  the hand-overs block does not list or approve with a key the admin key block calls another account's: B cannot
  approve as A from this computer while it is signed in to B (see Known limit for signed out). An approval sent anyway is refused with its own line ("made for another Kosmos+
  email", not "no key"); on the page that line is not seen, because the page reads again after a refusal and the block
  is then hidden (no key). The admin key block says why on its next read (cached up to a minute). Making the hand-overs
  block keep its line visible is a page change left out of this server-only card.
- server.js: one `signedInEmail()` read by both routes, so they cannot disagree about whose key is kept.
- One check, `adminkey.otherAccount(kept, email)`: a blank or missing email is not signed in (false), as make() reads
  it, so a whitespace email never hides a working key.

## Not changed
- `make()` still refuses with `already` while such a key is kept; setting it aside comes first.

## Order with #11784
Not required, reasoned (not measured): a key's adminId is made FROM the saved email (make() reads it), so the two only
part when the saved email changes after the key is made. On main today that happens only by a sign-in or company setup
(an email just proven, so the key is the wrong one) or by #11784's correction (also right). The one route that wrote an
unproven email over a set-up computer's, a setup start, was closed by #11776. So without #11784 the check can still
only fire on a computer that holds the wrong key or was signed in to another account on purpose; #11784 adds the
computers whose saved email was wrong before the key was made, which today show the wrong key as theirs.

## Known limit
A computer that is signed out, or signed in with an empty saved email or settings that cannot be read, has nothing to
compare: the kept key shows and approves as before (fail open, as before this change; Touch ID or the computer's
password still gates each signature). #11775 fills an empty email from the coordinator.

## Weakest premise
That a saved email differing from the key's adminId means the key is another account's. Since #11784 the saved email
is corrected from the coordinator's standing answer; before that change reaches a computer, a wrong saved email with a
right key would show this line wrongly. Setting aside keeps the key on disk (moved, not deleted),
but nothing on the screen brings a set-aside key back.
A second case: someone signs this computer into another Kosmos+ account on purpose while the first account's key is on
the company's admin list. The screen then offers to set aside a key that still works for that first account, and its
entry stays on the admin list until an admin removes it. Setting it aside is still the person's choice, and the line
tells them it is another email's key; the key on disk is kept.
(An account's email changing is not a third case: no statement in kosmos-relay coordinator/src sets `accounts.email`,
read from relay main for kosmos#11784, so an account keeps the email its key was named for.)

## Tests
server.adminkey-11786.test.js (11): the account's own key shows with the address in another case and spaces (control);
another email hides the key with the no-make line and offers set-aside; set-aside is refused for the own key and works
for the other; not signed in shows the key as before; the member and with-helper lines; adminIdOf; a blank email
shows the key; the hand-overs block lists nothing with another email's key and refuses its approval with its own line (control: the own key lists). The own key with the
address in another case and signed out both still list hand-overs; signed out, set-aside of another email's key is
refused; an approval with the own key (another case) reaches the signer, another email's does not. Mutants, measured (a perl edit of server.js, `node --test server.adminkey-11786.test.js`, restored from a copy):
showing the key anyway fails 2; leaving otherAccount out of asideable fails 3; dropping the hand-overs gate fails 1.
server.adminday-10826.test.js and engine/adminkey-7892.test.js: their loops over the stuck lines now include
otherAccount (member line promises no key; no-make line promises no key).
