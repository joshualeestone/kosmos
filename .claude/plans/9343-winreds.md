# kosmos#9343: the last two Windows reds, and an empty KNOWN_RED

Stacked on #9352 (wintests-9286), which put these files in the Windows job with the reds in KNOWN_RED.
The other three files on the card were fixed by #9336 and #9342.

## 1. engine/status.test.js, #2955 (the wall's detail line shows the home folder as ~)
- Test: built its path from process.env.HOME, which Windows does not set (the `undefined` on the card). It now uses
  os.homedir() and path.join, as the product reads it.
- Product: lookProblemFor shortened the home folder only before a `/`, so a Windows path would keep the user name.
  It now accepts either separator. A new arm checks both; a mutant without the backslash arm fails it on the Mac.
- Rejected: a test-only fix, which would leave the #2955 promise broken for a Windows path.

## 1b. Review fixes
- lookProblemFor compares the home prefix case-insensitively and with / and \\ alike on Windows (iteration 4: only the
  prefix is folded, so the cut never depends on it). A short 8.3 home is not covered.
- A sibling of the home folder (/Users/x2) is not shortened; a mutant without the separator check fails that arm.

## 1c. Not measured, stated
- The rule is a pure helper, homeAsTilde(bin, home, platform) (letter case ignored on win32 and darwin, / and \\ alike
  on win32, exact on linux), so its win32 arm (letter case, / for \\, a sibling) is
  tested on every host; a mutant without the fold fails on the Mac. Only the live process.platform arms need Windows CI.
- On Windows the sibling arm proves the refusal, not the no-swap rule: the proxy's swap splits on checkout + '/', which a
  JSON-escaped C:\\Users path never matches. The no-swap rule is proven on the Mac (a mutant that swaps fails there).

## 2. ios.store-shots-proxy-6262, "a sibling of the checkout is not swapped"
- Windows keeps temp inside the user's home, so the stand-in checkout's sibling carries the user's name and the leak
  guard rightly answers 502 (measured, run 46215199167: "LEAK /sibling: user").
- The arm now asserts what holds everywhere: the sibling is never swapped. It is either refused by the name guard (502
  and "LEAK /sibling: home|user") or comes back unchanged (200, exactly CHECKOUT-other/x). It runs on Windows.
- A refusal is accepted only with the checkout inside the home folder (any letter case, / and \\ alike), which is
  where Windows keeps temp; anywhere else, a Mac by default or a Windows temp on another drive, a wrong refusal of
  the sibling still fails the arm.
- Premise: the Windows refusal is the guard's USER-name check (its home check cannot read a JSON-escaped C:\\Users path).
  Where that check is off (a name of 2 characters or fewer, or a word on the board page), the answer is 200 unchanged,
  which the arm also accepts.
- Rejected: a skipOnWin32. The helper allows that only for something Windows does not have, and the sibling rule
  exists there (review iteration 1). Also rejected: moving the stand-in checkout outside the home (no such folder on a
  laptop).

## tools/windows-tests.js
- Both KNOWN_RED entries removed; the comments that said the reds were still listed are updated.

## Weakest premise
Measured, run 46215199167: status.test.js 228 pass 0 fail; the proxy file 13 pass 0 fail; a copy of the sibling arm with the proxy's log printed shows the checkout under C:\Users\runneradmin and "LEAK /sibling: user", so the 502 is the leak guard on the user name. Left: the product half (a backslash home path becomes ~) is tested with a built path, never seen on a real Windows wall, which rarely shows a tmux line at all.
