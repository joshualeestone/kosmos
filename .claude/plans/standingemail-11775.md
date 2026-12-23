# kosmos#11775: computers signed in before #11773 save their Kosmos+ email from the coordinator

Stacked on #11777 (signinemail-11773, Renet), for its `saveEmail` and `forgetting`. Rebased onto main once that merges.
Relay half: kosmos-relay branch standingemail-11775 (`/v1/mac/standing` answers with the account's `email`).

## Why
A computer that signed in to an existing account before #11773 holds no Kosmos+ email. `/api/org/adminkey` reads that
email, so its company admin is never offered an admin key. The computer is set up, so it never sees the sign-in card again.

## Change
- engine/mac-standing.js: `parseEmail(answer)` reads `email` (trimmed; null when absent or not an address).
  `fetchStandingAnswer()` resolves `{ standing, email }`; `fetchStanding()` keeps its string contract on top of it.
- engine/remote.js: the default fetcher is `fetchStandingAnswer`. `refreshStandingIfStale` accepts a string or
  `{ standing, email }`. After the existing guard (no Forget started, still enrolled, same identity as when it asked),
  `saveAccountEmail(email)` saves it through `saveEmail` when the settings hold none or a different one (case ignored).

Renet's conditions (m18280): no save after a Forget has started (the guard's `forgetting`), and a different email is
replaced only while enrolled (the guard's `enrolled()`).

## Rejected
- A new coordinator route for the email: the computer already polls standing with its own key.
- Changing `fetchStanding()` to return an object: its callers and tests rely on the string.

## Tests
- engine/remote-standingemail-11775.test.js (7): parseEmail; empty saved; different replaced; same in another case kept;
  no email / string fetcher change nothing; identity changed meanwhile; unenrolled meanwhile. Removing the save call
  fails 2 of 7.
- mac-standing, remote-standing-refresh, remote-unreadable-4308, remote-kosmosplus: 68/68 together with the new file.

## Weakest premise
The `forgetting` arm of the guard has no test of its own here: driving a real Forget mid-fetch needs the tunnel
fixtures. It is the same guard line the identity and enrolment tests reach.
