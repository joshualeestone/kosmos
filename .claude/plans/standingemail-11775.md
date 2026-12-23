# kosmos#11775: computers signed in before #11773 save their Kosmos+ email from the coordinator

Stacked on #11777 (signinemail-11773, Renet), for its `saveEmail` and `forgetting`. Rebased onto main once that merges.
Relay half: kosmos-relay branch standingemail-11775 (`/v1/mac/standing` answers with the account's `email`).

## Why
A computer that signed in to an existing account before #11773 holds no Kosmos+ email. `/api/org/adminkey` reads that
email, so its company admin is never offered an admin key. The computer is set up, so it never sees the sign-in card again.

## Change
- engine/mac-standing.js: `parseEmail(answer)` reads `email` (trimmed; null when absent, not an address, or holding
  whitespace, control, format, private-use, unassigned or surrogate characters). `fetchStandingAnswer()` resolves `{ standing, email }`;
  `fetchStanding()` keeps its string contract on top of it.
- engine/remote.js: the default fetcher is `fetchStandingAnswer`. `refreshStandingIfStale` accepts a string or
  `{ standing, email }`. After the existing guard (no Forget started, still enrolled, same identity as when it asked),
  `saveAccountEmail(email)` saves it through `saveEmail` only when the settings hold no email, and only once the standing
  write itself worked (`fedSetStanding` now returns `write`'s answer): an unwritable settings file refreshes every poll,
  and each would otherwise print saveEmail's failure line.

Renet's conditions (m18280): no save after a Forget has started (the guard's `forgetting`); and no race with a setup,
which round 1 showed is only safe if a saved email is never replaced (below).

## Rejected
- Replacing a different saved email (the card's "or hold a different one"). Review round 1: setupStart writes the
  typed email before its code is checked and setupComplete sends it back with the code, and an enrolled computer can
  run that (a rename). A refresh in between would send the wrong email with the code. No in-memory flag marks that
  step, so the only safe rule is to fill an empty email. Left uncovered: a computer holding a stale different email
  (#11773's name-match edges, or a rename's email step abandoned on an enrolled computer, which predates this), whose
  way out stays Remove this computer and sign in again. One more narrow route (reviews 4 and 6): once an empty email
  has been filled with account A's, a later company setup for account B that fails after writing its identity leaves
  the computer enrolled as B holding A's email (companyComplete writes an email only when it succeeds), and the admin
  key route reads it. Before this change that field stayed empty. Not fixed here: clearing the email where the
  identity changes would also wipe the typed email setupComplete needs for a retry, and the case needs a failed
  company setup on a computer already signed in to another account. Its way out is the same.
- Skipping the save while a sign-in or company setup is under way (round 1's suggestion). Both write their own email
  when they finish, after any fill here, so the skip guarded nothing, and a stale session (a page closed without
  Cancel) would have blocked the repair until a restart. Round 2 found it untested; it was removed.
- A new coordinator route for the email: the computer already polls standing with its own key.
- Changing `fetchStanding()` to return an object: its callers and tests rely on the string.

## Tests
- engine/remote-standingemail-11775.test.js (8): parseEmail (control, format, private-use and surrogate characters
  too); empty saved; a saved email never replaced; spaces-only counts as none; no email / string fetcher change nothing;
  identity changed meanwhile; unenrolled meanwhile; an unwritable settings file tries no email save and prints no
  failure line. Each refresh test asserts its fetcher ran. Removing the save call fails 2; removing the enrolment arm
  fails 1; removing the write check fails 1.
- engine/mac-standing.test.js (+2): fetchStandingAnswer through the fake tunnel; the default refresh (no injected
  fetcher) saves the email. Reverting the default fetcher to fetchStanding fails 1.
- mac-standing, remote-standing-refresh, remote-unreadable-4308, remote-kosmosplus with the new file: 71/71.

## Timing
The email arrives with the next standing refresh: within a minute with remote access on while a board tab polls (the background report runs every 10 minutes), up to 12 hours with it off
(OFF_STANDING_TTL_MS). An admin on such a computer may wait that long for the admin key offer.

## Weakest premise
The `forgetting` arm of the guard has no test of its own. Starting a real Forget inside an injected fetcher would run
forgetNow against this sandbox's tunnel state, which I did not want to point at a real tunnel. It is the same guard
line the identity and enrolment tests reach. saveEmail's failure line still says "signed in"; it is #11773's line and
is left to that branch. The unreadable-file arm of saveAccountEmail is untested too.
