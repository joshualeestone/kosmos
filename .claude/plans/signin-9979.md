# signin-9979: the Windows window says Kosmos is busy, not that it could not sign you in, when its check only got no answer

**Posture:** production

## Finished looks like
1. After an update's swap, while the restarted board is too busy to answer, the board window does not say "Kosmos could not sign you in"; it says Kosmos is busy and shows the board by itself once it answers.
2. Every real refusal (a listener that answers without proving, a token that cannot be read, nothing listening past the full check's wait, and no answer for longer than the patience) still shows the refusal page, and nothing signed-in loads before a proof.
3. Kosmos.exe is rebuilt from the source, signed, and verify-launcher.ps1 reproduces it.

## What held the board (measured, board.log 12-05 02:48:42 to 02:49:28 UTC)
One status snapshot, 45.3 s: 11 scheduled-task queries 9.1 s (normally about 0.25 s), one `claude agents --json` at its 15 s limit (a cold roster cache), about 21 s not in any blocking command. Split to #9998; not changed here.

## Shape (decided)
- ShowNotConfirmed takes the check that failed. NoAnswer (while RecoverBoard can still sign the window in, under AutoRecoveriesLimit) shows StillStartingPage; anything else shows NotConfirmedPage, as before.
- While the busy page is up, RecoverBoard's look decides (StopsSayingBusy): a proof signs in as before; NotProven switches to the refusal at once; NoListener, NoAnswer and TokenUnreadable stay busy (a board restarting or busy) until StillStartingPatienceMs (3 min), then the refusal's words.
- The quick check's Refuse is passed as NotProven (NavigationDecision refuses only that).
Rejected: waiting longer inside CheckBoardPatiently (it would hold a navigation, and a stalling squatter, longer with nothing on screen); changing the refusal's words for every case (a squatter or a wrong board must still read as a refusal).

Weakest part: the 3-minute patience is a judgement, several times the measured 46 s; a board stalled longer after a swap shows the refusal words again until it proves. The live check (a real Update press) needs a release carrying this launcher.

## Tests
tools.win-launcher-busy-9979.test.js (6): the rule's text and patience bounds; ShowNotConfirmed's choice and the cap; RecoverBoard's switch and sign-in order; every refusal site passes its check; the page's words (no em dash, dark theme); a probe compiled beside the launcher runs both rules over every ReuseCheck and the patience's edges. tools.win-launcher-reproof-6882.test.js updated for the new signature. All 25 launcher test files and the policy tests: 518 tests, all pass after the exe commit.
