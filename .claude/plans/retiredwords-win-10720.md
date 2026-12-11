# retiredwords-win-10720: the Windows uninstall summary stops promising the name is free again after a day

**Posture:** production

Card: kosmos#10720 (Renet's; the Windows line handed to Homer by Splinter, 2026-12-10 21:34 CST). The iPhone and board
words are on Renet's own branch `retiredwords-10720`.

## Why
When an uninstall retires the computer at Kosmos+, `engine/win32uninstall.js` reports "told the Kosmos+ service this
computer is going away, so its Kosmos+ address is retired (the name is free again after a day)". Kosmos+ does not keep
the "free again after a day" promise on every path, so the summary must not make it.

## Change
1. `engine/win32uninstall.js` (~line 1007): drop the parenthesis; keep the rest of the sentence word for word.
2. `engine/win32uninstall.retire-6391.test.js`: assert the summary's lines make no "free again" promise.

## Done when
- The summary line reads "told the Kosmos+ service this computer is going away, so its Kosmos+ address is retired".
- The new assertion fails on the old line (control) and passes on the new one.
- Every test file naming win32uninstall passes, plus the policy tests (fixture-discipline, no-name-refs, separator guard).

## Out of scope
`install/setup.sh:3107` (Mac and Linux uninstall) carries the same promise; #10720 names only the iPhone and Windows, so
it is flagged to the card, not changed here.
