# keyhelperwin-9277: an API-key Claude account's key helper works on Windows

Card: kosmos#9277 (Splinter's hand-off 20:47 CST 11-28; claimed by Baron Draxum).

## Measured (windows-latest, Claude Code 2.1.332)
Probe branch apikeyhelper-9277-never-merge, run 46218215141. Claude Code was pointed (ANTHROPIC_BASE_URL) at a
local server that recorded the x-api-key it was sent; each variant had its own fake key.
- Without Git Bash (Git hidden): Kosmos's `cat '<keyfile>'` FAILED ("'cat' is not recognized as an internal or
  external command", cmd.exe's own words); no key arrived. `type "<keyfile>"`, a node one-liner and a PowerShell
  Get-Content form all delivered their key.
- With Git Bash (the runner as it comes): every form delivered its key, `cat` included, because the runner's PATH has
  Git's usr\bin (cat.exe). Round 1's shell probe failed with a cmd.exe error in BOTH arms, so Claude Code runs the
  helper through cmd.exe either way.
- Controls in both arms: `echo <key>` delivered (positive), `exit 7` delivered nothing (negative).
So `cat` works on Windows only when some cat.exe is on PATH. Reasoned, not measured: a default Git for Windows install
puts only Git\cmd on PATH (no cat.exe), so a person with Git installed is likely in the failing case too.

## Change
- engine/claudeaccounts.js: apiKeyHelperCommand(dir, {platform}) is `type "<keyfile>"` on win32 (cmd's own command;
  Windows never allows `"` in a name), and `cat '<keyfile>'` elsewhere as before. wireApiKeyHelper threads the seam.
- rewireStaleHelper(settingsPath, dir, {platform}): on win32 only, rewrites the old Kosmos `cat` of THIS account's key
  file (the exact string, or the same file under another spelling: case and separator; an 8.3 name through realpath,
  reasoned, not measured on Windows) to the Windows form.
  Any other helper, a `cat` of another account's key file included, is the person's and stays. A missing settings
  file is never created. The read, compare and write hold `<settings.json>.lock`, the lock trust.js's bypass-consent
  write takes, so an agent launch at the same moment loses nothing; a held lock answers busy.
- rewireAllStale(rows): that, over the API-key rows of accounts.list().
- rewireAtStart({list, schedule, log}): at board start on Windows, rewireAllStale with a 250 ms lock wait an account;
  a busy account is tried again a minute later with no wait, up to 5 more times (the wireDefaultHooksTry pattern),
  then one log line. server.js only calls it. Never stops the board.
- Tests (engine/claudeaccounts.test.js, selected for the Windows job): the form per platform; the helper run through
  the default shell (cmd.exe on Windows, with Git's folders taken off PATH so the runner's cat.exe cannot hide the bug)
  prints exactly the key from a folder with a space and an ampersand, the old cat form gives no key under the same
  PATH (a control), and `where cat` finds nothing there; the rewire cases (busy, another spelling, another account).

## Decided, not missed
- Rejected the node form: it embeds the runtime's path, which an update can move, leaving a stale helper. `type` needs
  nothing but cmd. Rejected PowerShell: slow to start on every key read, and its quoting differs by caller.
- Weakest premise: that Claude Code keeps running the helper through cmd.exe. If a later version runs it in Git Bash,
  `type` there describes a command instead of printing a file. The measurement and the version are on the card.
- A `%NAME%` pair in the path that names a set variable would be expanded by cmd. Windows names may hold `%`; rare,
  left as a residual on the card.
