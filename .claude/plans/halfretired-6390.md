# halfretired-6390: an earlier sign-in already removed on the account page is cleared, not stranded (kosmos#6390)

Renet's 10-17 note on #6390: clearHalfIdentity reads a "this computer was retired" refusal of its own retire as a failure,
so it logs "may show on the account page until it is removed there" and marks the attempt stranded, and a later "name in
use" is then blamed on it with "Remove it on your account page", which is already done.

## The call
- clearHalfIdentity reads that refusal with retiredAlready (Forget's reader since #6422): cleared, not stranded, logged as
  "already removed from your Kosmos+ account; cleared here".
- The stranded-name tests used retire-refused, which IS the retired sentence; they now use retire-401-other (a final
  refusal that is not "retired"), so they still test a stranded attempt.

## Weakest premise
That a name held by an attempt removed on the account page is released with it; if not, the "name in use" after it says
the coordinator's sentence, not ours. Its live check is the card's other half (a real removal on a test account).
