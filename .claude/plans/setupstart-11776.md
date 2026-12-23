# setupstart-11776: Settings' email setup saves no email on a computer already set up, until its code enrols

Card: kosmos#11776 (found by the review of #11773). Night shift, Baron Draxum, 2026-12-23.

## The call
On a computer already set up (or one a sign-in sets up during the start's wait), setupStart saves nothing and holds
the email in memory; setupComplete saves the email it used only after the coordinator took that email's code and
registered this computer (or a Sign out cancelled a register that still left the new identity). A recognised
reinstall saves nothing. Forget and Sign out drop a held email.

## Rejected
- Refusing the start ("Remove this computer first"): the card's first option, built in round 0 and removed in
  review 2. A Forget keeps the saved email and the in-app sign-in saves none (#11773 unmerged), so the comparison is
  against a stale or empty value: it refused the real owner and let another account through.

## Weakest premise
That a successful `setup complete` with a held email always means this computer is now that account's. The
coordinator checked that email's code, which is the only proof the board can see; a recognised reinstall returns
before it.

## What would change my mind
A coordinator path where `setup complete` succeeds without consuming the code, or #11777 changing what the saved
email means.

## Steps
1. setupStart: trim, busy(), read signinEpoch, start; after the wait save (fresh) or hold (set up / busy); a wait
   cut by Forget or Sign out keeps nothing and says so.
2. setupComplete: use the held email, else the saved one; save after a real (or cancelled-but-written) enrolment,
   never while forgetting.
3. forget() and signinCancel() drop the held email; resetForTests too.
4. Tests in engine/remote.test.js, each guarded by a mutant.
