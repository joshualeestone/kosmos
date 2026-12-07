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

## Review 1 (opus): 0 BLOCKER, 0 WARNING, 2 NIT, both fixed
- The weakest premise holds on the coordinator (read, kosmos-relay main 6e7128150): the retired refusal comes only from a
  retired row, and register treats a retired holder on the same account as free.
- Tests: look-alike lines (gateway, 403, another route) stay stranded in the sign-in path too; the Settings setup has a
  removed-already arm.

## Review 2 (sonnet): 0 BLOCKER, 0 WARNING, 1 NIT, fixed
- The setup arm now asserts the coordinator's sentence is kept and the "cleared here" log line.

## Review 3 (opus): 0 BLOCKER, 0 WARNING, 1 NIT, fixed
- A fixture with the line today's tunnel prints on every platform (retire-mac-now), in both removed-already loops.
- Live, 12-05 19:17 CST: a removal on the account page ended the tunnel in 9 s and Forget answered retired (card comment).

## Review 4 (sonnet): 0 BLOCKER, 0 WARNING, 1 NIT, fixed
- The two loop comments now name all four modes (wordings, prefixes, line ends).
