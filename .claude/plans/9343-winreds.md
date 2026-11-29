# kosmos#9343: the last two Windows reds, and an empty KNOWN_RED

Stacked on #9352 (wintests-9286), which put these files in the Windows job with the reds in KNOWN_RED.
The other three files on the card were fixed by #9336 and #9342.

## 1. engine/status.test.js, #2955 (the wall's detail line shows the home folder as ~)
- Test: built its path from process.env.HOME, which Windows does not set (the `undefined` on the card). It now uses
  os.homedir() and path.join, as the product reads it.
- Product: lookProblemFor shortened the home folder only before a `/`, so a Windows path would keep the user name.
  It now accepts either separator. A new arm checks both; a mutant without the backslash arm fails it on the Mac.
- Rejected: a test-only fix, which would leave the #2955 promise broken for a Windows path.

## 2. ios.store-shots-proxy-6262, "a sibling of the checkout is not swapped"
- Windows keeps temp inside the user's home, so the stand-in checkout's sibling carries the home folder and the leak
  guard rightly answers 502. The arm skips on Windows with that reason; the store shots are taken only on a Mac.
- Rejected: moving the stand-in checkout out of the home folder on Windows (no such folder on a laptop).

## tools/windows-tests.js
- Both KNOWN_RED entries removed; the comments that said the reds were still listed are updated.

## Weakest premise
That the 502 is the leak guard. Measured on windows-latest with a copy of the arm that prints the proxy's log.
