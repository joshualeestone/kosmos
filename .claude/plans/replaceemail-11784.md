# kosmos#11784: the standing refresh replaces a saved Kosmos+ email that names another account

Stacked on #11783 (standingemail-11775, kosmos#11775), which fills an EMPTY saved email from the coordinator's
standing answer. Rebased onto main once that merges. Needs the same relay half (kosmos-relay standingemail-11775).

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
- engine/remote.js companyComplete and server.js /api/org/adminkey comments name the replacement.

## Not changed
- An admin key already made under the wrong email is kept as it is: once a key is kept the screen offers none, and
  setting one aside covers only an unreadable key, another company's, or a gone key. Correcting the email reaches only
  keys not yet made. Follow-up on the card (set aside a kept key whose email is not the account's).
- setupComplete reads the email a start held in memory first (#11776's `setupStartedEmail`), so replacing the saved
  one while a setup is open does not change the email its code is sent with.

## Weakest premise
That the email the signed standing answer names is the one the admin key should name. The board saves it as sent and
does not check it further; it rests on the coordinator answering its own record for the signing computer's account.
An account's email does not change there (no statement in coordinator/src sets `accounts.email`; read from kosmos-relay
main), so the answer cannot drift from the account it names.
