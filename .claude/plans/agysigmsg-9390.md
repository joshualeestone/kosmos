# kosmos#9390: a signature check that could not run says so

## What
On Windows, `engine/runners.js` `authenticodeOf` resolved every PowerShell failure (timeout, missing PowerShell, a
PowerShell error, nothing printed) as `{ status: 'Unknown' }`, and the installer then told the person "the Antigravity
download is not signed by Google". That is a tampering sentence for an environment failure (#9389 was one).

## Change
- `authenticodeOf` adds `unchecked: <reason>` to its failure answers; a successful read keeps its `{ status, subject }`
  shape (Baron's #9389 test pins that).
- `signatureUnchecked(err)` (new, pure, not exported) turns execFile's error into words: win32update's cases (`engine/win32update.js`
  `authenticodeOf`) plus a spawn-refusal branch, and its `powershellReason` filter plus lines starting `<`. stderr is read from the error message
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
runs; could-not-run arms (see the file; eleven after round 2) each give the new sentence with its reason, no prove call, nothing installed; two controls (another
signer still says "not signed by Google"; Google's signature installs, proving the fake reaches authenticodeOf).
Against main's runners.js every could-not-run arm fails and the two controls pass.

## Review round 1
- SHOULD-FIX taken: this script has no `$ErrorActionPreference = 'Stop'`, so the #9389 failure (Security module will
  not load) exits 0 and prints `{"status":"","subject":""}`; err is null and the old code still said "not signed by
  Google". Now an empty status is `unchecked` ("Windows PowerShell gave no signature status for the download"), because
  Get-AuthenticodeSignature always reports a status when it runs. Rejected adding `Stop` to the script: it would route
  CLIXML noise and paths into the sentence, and the empty-status rule covers any non-stopping error. Test arm added in
  that exact shape; reverting the line fails only that arm. The exit-1 arm is kept for a script that does stop.
- NIT taken: lines starting `<` (CLIXML's XML) are dropped from the reason.
- NITs left, stated: a "Cannot find path '<staging path>'" stderr line would show the person their own Kosmos folder
  path; PowerShell 5.1 writes stderr in the console code page, so on a non-English Windows a reason may be garbled
  (win32update has both too). The reason is parsed from err.message, not the stderr argument, to stay off the callback
  line #9389 edits; it would break only if a newline entered the command line, which is a fixed string.

## Review round 2 (NITs only)
- Taken: a spawn refusal with a string code (EACCES, EPERM) says "Windows would not start PowerShell (<code>)", not
  "ended with code"; arms added for ETIMEDOUT, maxBuffer and EACCES; the comment and this plan's test count corrected.
- Left, stated: a file removed by antivirus between the checksum and the signature check reads "could not check" (still
  discarded; the cause is outside Kosmos). A check that RAN and reports UnknownError still says "not signed by Google"
  (pre-existing, the conservative reading).
