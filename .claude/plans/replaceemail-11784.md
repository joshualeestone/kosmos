# kosmos#11784: the standing refresh replaces a saved Kosmos+ email that names another account

Builds on kosmos#11775 (#11783, merged), which fills an EMPTY saved email from the coordinator's standing answer.
Needs the same relay half (kosmos-relay standingemail-11775).

## Why
A computer can be enrolled as one account while its settings hold another account's email, and `/api/org/adminkey`
then offers the admin key under the wrong email. Routes (from #11775's review): before #11773 a Forget kept the email
and the in-app sign-in saved none (set up as A, forgotten, signed in as B); before #11776 a setup start on a set-up
computer saved an unproven email; a typed email from an abandoned start on an unenrolled computer that then enrols by
a route that saves nothing; an email filled for A that survives a failed company setup for B.

## The premise #11775 left open, measured
#11775 kept fill-only because an answer asked before a rename or re-enrolment finished might name the old account on
the same computer id. Read from kosmos-relay main: every registration mints a new id (`util::new_id()` in each
registration path in coordinator/src/signin.rs), and no `UPDATE macs` statement sets `account_id`. So a change of
account is always a new id, which the guard after the standing fetch already catches (`macIdHere() !== idBefore`).

## Change
- engine/remote.js `saveAccountEmail`: saves the answer's email when the saved one is empty or differs from it
  (trimmed, case-insensitive). The same address in another case is left as it is.
- engine/remote-standingemail-11775.test.js: "a saved email is never replaced" becomes "a different saved email is
  replaced"; new cases keep the same address in another case with spaces around it, replace a look-alike with a
  non-ASCII capital (the fold is ASCII-only, as the coordinator's), and leave a different saved email alone when the
  answer has no email, the identity changed, or a Forget is under way. Reverting to fill-only fails 2; a full
  Unicode lowercase fails 1.
- engine/remote.js companyComplete and the server.js `signedInEmail()` comment name the replacement.

## Not changed
- An admin key already made under the wrong email: kosmos#11786 (on main) shows it as another account's key, hidden
  with a line saying why, set-aside offered, and hand-overs refuse it. This change is what turns that on for existing
  computers: with fill-only, a computer holding a wrong email W kept seeing its W key as its own; after the next
  refresh replaces W with the coordinator's X, the W key reads as another account's. That is right (the key's entry
  names W; the coordinator lists this computer under X). What a person sees: an admin whose W key is already on the
  company admin list, on a computer the coordinator lists under X, no longer sees that key here and cannot approve
  hand-overs with it from this computer; setting it aside is offered, and nothing on screen brings it back. A key
  made under the same address in another case never flips: the replacement's fold and adminkey's adminIdOf are the
  same trim plus ASCII-lowercase.
- setupComplete reads the email a start held in memory first (#11776's `setupStartedEmail`). That covers a start on an
  enrolled computer. A start on an unenrolled one is read back from the saved email, and the refresh does not run on an
  unenrolled computer, so it cannot replace that one either; only a computer enrolled between the start and the code
  step could, and no route to that was found.
- The correction arrives with the next standing refresh: within a minute while a board is open, otherwise within
  about ten minutes (the report timer), up to 12 hours with remote access off (`OFF_STANDING_TTL_MS`). Until then the
  admin key screen still names the wrong email.

## Weakest premise
That the email in the standing answer is the one the admin key should name. It is NOT signed: the coordinator's
receipt covers the standing, not the email (it sits outside `receipt`), and the board does not verify the receipt. The
trust rests on the TLS connection the tunnel program's one-shot `mac-request` makes to the configured coordinator: the
signature on the request proves who asked, not who answered, and the answer is the coordinator's record for that
computer's account. Whoever could repoint the coordinator already controls the standing, so this adds no new exposure.
This change lets that unsigned field replace a saved value rather than only fill an empty one, so it trusts the
connection a little further than #11775 did. An account's email does not change on the coordinator (no statement in
coordinator/src sets `accounts.email`; read from kosmos-relay main), so the answer cannot drift from the account.
When #11801 (Renet) lets a personal account change its email, this refresh is how that account's other computers learn
the new address; slice 1 refuses accounts in a company, so no address holding an admin key changes yet.
