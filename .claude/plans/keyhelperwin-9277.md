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
- rewireStaleHelper(settingsPath, dir, {platform}): on win32 only, rewrites exactly the old Kosmos `cat` string to the
  Windows form; any other helper is the person's and stays; no settings file is never created.
- server.js: at board start on Windows, rewireStaleHelper for every API-key account (accounts.list rows with apiKey),
  so accounts made before this fix get a working helper. Never stops the board.
- Tests (engine/claudeaccounts.test.js, selected for the Windows job): the form per platform; the helper run through
  the default shell (cmd.exe on Windows, with Git's folders taken off PATH so the runner's cat.exe cannot hide the bug)
  prints exactly the key from a folder with a space and an ampersand; the rewire cases.

## Decided, not missed
- Rejected the node form: it embeds the runtime's path, which an update can move, leaving a stale helper. `type` needs
  nothing but cmd. Rejected PowerShell: slow to start on every key read, and its quoting differs by caller.
- Weakest premise: that Claude Code keeps running the helper through cmd.exe. If a later version runs it in Git Bash,
  `type` there describes a command instead of printing a file. The measurement and the version are on the card.
- A `%NAME%` pair in the path that names a set variable would be expanded by cmd. Windows names may hold `%`; rare,
  left as a residual on the card.
