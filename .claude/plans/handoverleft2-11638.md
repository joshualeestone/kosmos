# handoverleft2-11638: what #11632's review loop left open

Card: kosmos#11638. Built on handoverleft-11632 (kosmos PR #11639, merged 12-21 as 7104bddcf2); rebased onto main.

## Pieces

1. `engine/handoverapprove.js` `pending()`: an unreadable row whose id is well formed and names a hand-over that is
   also listed readably is a disagreement, read as "Kosmos+ could not be asked". An unreadable row naming nothing
   listed still leaves the good rows shown.
2. `server.js` POST `/api/org/handovers`: an id the list could never hold (the engine's `ID` shape) is a 400 before the
   one-approval slot or the signer is reached. This replaces the empty-id test, whose premise it removes.
3. `server.handovers-8710.test.js`: the one-at-a-time test fails at once if the first approval is answered before it
   reaches `approve()`, instead of polling until the timeout.

## Rejected

- Answering an oversize body with 400 instead of 500: `readBody` destroys the request when the body passes the limit, so
  no answer reaches the client either way. Measured: the test saw "other side closed", not a status.
- Re-wrapping the long plan line in `.claude/plans/handoverleft-11632.md`: that file records #11632's work as reviewed.
