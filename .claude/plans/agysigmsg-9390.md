# kosmos#9390: a signature check that could not run says so

## What
On Windows, `engine/runners.js` `authenticodeOf` resolved every PowerShell failure (timeout, missing PowerShell, a
PowerShell error, nothing printed) as `{ status: 'Unknown' }`, and the installer then told the person "the Antigravity
download is not signed by Google". That is a tampering sentence for an environment failure (#9389 was one).

## Change
- `authenticodeOf` adds `unchecked: <reason>` to its failure answers; a successful read keeps its `{ status, subject }`
  shape (Baron's #9389 test pins that).
- `signatureUnchecked(err)` (new, pure, not exported) turns execFile's error into words: the same cases and the same
  stderr filter as `engine/win32update.js` `authenticodeOf`/`powershellReason`. stderr is read from the error message
  (execFile writes "Command failed: <cmd>" then stderr), so the callback's `(err, stdout)` line is untouched.
- `installAntigravityWin32`: `sig.unchecked` -> "Kosmos could not check the Antigravity download's signature on this
  computer (<reason>), so it was discarded". The file is discarded either way (fail closed, unchanged).

## Decisions
- Reason in parentheses rather than after a colon (the card's wording): the sibling sentences end ", so it was
  discarded", and after a colon and a reason the "it" would read as the reason. Reversible copy.
- Not exported, and the callback signature unchanged: Baron's #9389 (`agysig-psmod-9389`) edits the execFile options
  line, the comment above `authenticodeOf`, and `module.exports`. Staying off those lines keeps the two merges clean.
- Weakest premise: that execFile's error message carries stderr after its first line. True for Node's execFile on a
  non-zero exit; if it did not, the reason falls back to "Windows PowerShell ended with code N", still not the
  not-signed sentence.

## Test
`engine/runners.agysig.unchecked-9390.test.js`: execFile replaced before runners.js loads, so the REAL authenticodeOf
runs; six could-not-run arms (timeout, ENOENT, signal, PowerShell's error with position lines, exit with no reason,
nothing printed) each give the new sentence with its reason, no prove call, nothing installed; two controls (another
signer still says "not signed by Google"; Google's signature installs, proving the fake reaches authenticodeOf).
Against main's runners.js the six arms fail and the two controls pass.
