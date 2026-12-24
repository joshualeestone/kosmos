# kosmos#11775: computers signed in before #11773 save their Kosmos+ email from the coordinator

Built on #11773 (Renet, merged as #11777) for its `saveEmail` and `forgetting`; based on main after it.
Relay half: kosmos-relay branch standingemail-11775 (`/v1/mac/standing` answers with the account's `email`).

## Why
A computer that signed in to an existing account before #11773 holds no Kosmos+ email. `/api/org/adminkey` reads that
email, so its company admin is never offered an admin key. The computer is set up, so it never sees the sign-in card again.

## Change
- engine/mac-standing.js: `parseEmail(answer)` reads `email` (trimmed; null when absent, not an address, or holding
  whitespace, control, format, private-use, unassigned or surrogate characters). `fetchStandingAnswer()` resolves `{ standing, email }`;
  `fetchStanding()` keeps its string contract on top of it.
- engine/remote.js: the default fetcher is `fetchStandingAnswer`. `refreshStandingIfStale` accepts a string or
  `{ standing, email }`. After the existing guard (no Forget under way, still enrolled, same identity as when it asked),
  `saveAccountEmail(email)` saves it through `saveEmail` only when the settings hold no email, and only once the standing
  write itself worked (`fedSetStanding` now returns `write`'s answer): an unwritable settings file refreshes every poll,
  and each would otherwise print saveEmail's failure line.

Renet's conditions (m18280): no save while a Forget is under way (the guard's `forgetting`); and no race with a setup or
sign-in, which is why a saved email is never replaced (below). Superseded by kosmos#11784
(.claude/plans/replaceemail-11784.md), which replaces a different one once mac_id behaviour was measured.

## Rejected
- (Superseded: kosmos#11784 now replaces a different saved email, after measuring that every registration mints a
  new mac_id.) Replacing a different saved email (the card's "or hold a different one"). Round 1 rejected it because setupStart
  wrote the typed email on an enrolled computer before its code was checked; #11776 (now on main) stopped that, so
  that reason is gone (review round 9). It stays out of this change for a narrower reason: an email a sign-in, setup
  code or company setup has just saved must not be undone by a standing answer asked before it finished, and the guard
  after the fetch catches an identity change, not an account change on the same identity. Whether a rename or a
  re-enrolment keeps mac_id is not measured. Filling an empty email cannot undo anything.
  Left uncovered, and a follow-up card: a computer enrolled as one account while holding another's email. Routes:
  before #11773 a Forget kept the saved email and the in-app sign-in saved none, so a computer set up as A, forgotten,
  then signed in as B holds A's (review round 10, likely the commonest); before #11776 a setup start on a set-up
  computer saved an unproven email; a typed email from an abandoned start on an unenrolled computer that then enrols by
  a route that saves nothing; and an email filled for A that survives a failed company setup for B. Their way out
  today is Remove this computer and sign in again.
- Skipping the save while a sign-in or company setup is under way (round 1's suggestion). Both write their own email
  when they finish, after any fill here, so the skip guarded nothing, and a stale session (a page closed without
  Cancel) would have blocked the repair until a restart. Round 2 found it untested; it was removed.
- A new coordinator route for the email: the computer already polls standing with its own key.
- Changing `fetchStanding()` to return an object: its tests rely on the string (no production code calls it now; engine.reachable.test.js excuses it).

## Tests
- engine/remote-standingemail-11775.test.js (9): parseEmail (control, format, private-use and surrogate characters
  too); empty saved; a saved email never replaced; spaces-only counts as none; no email / string fetcher change nothing;
  identity changed meanwhile; unenrolled meanwhile; a Forget under way meanwhile (through setForgettingForTests); an unwritable settings file tries no email save and prints no
  failure line. Each refresh test asserts its fetcher ran. Removing the save call fails 2; removing the enrolment arm
  fails 1; removing the write check fails 1.
- engine/mac-standing.test.js (+2): fetchStandingAnswer through the fake tunnel; the default refresh (no injected
  fetcher) saves the email. Reverting the default fetcher to fetchStanding fails 1.
- mac-standing, remote-standing-refresh, remote-unreadable-4308, remote-kosmosplus with the new file: 72/72.

## Timing
The email arrives with the next standing refresh: within a minute with remote access on while a board tab polls (the background report runs every 10 minutes), up to 12 hours with it off
(OFF_STANDING_TTL_MS). An admin on such a computer may wait that long for the admin key offer.

## Weakest premise
That an answer asked before a rename or re-enrolment finished could name the old account on the same mac_id: reasoned,
not measured. If those always change mac_id, replacing a different email would be safe and close both residuals.
The `forgetting` arm is tested by setting the flag directly (a test-only setter), not by running a Forget. saveEmail's failure line no longer says "signed in" (this change is its first caller with no sign-in). The
unreadable-file arm of saveAccountEmail is untested; from its one caller it is practically unreachable, since the
standing write just before it refuses an unreadable file.
