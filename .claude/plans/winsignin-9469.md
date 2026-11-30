# winsignin-9469: Sign in again on Windows opens the browser, and the dialog always has the link (kosmos#9469)

**Done means:** in a served Windows build, Sign in again opens the sign-in page in the browser; and with an opener that does nothing, a person finishes from the dialog (Open the sign-in page, or Copy the link). No terminal.

**Cause, measured on Windows 11 (2026-11-30, Claude Code 2.1.332, throwaway config folder):** Claude prints `https://claude.ai/oauth/authorize?<one token>`, with no redirect_uri. signinLinkToOpen refused any link without one, so nothing opened, silently. On a Mac with the same version Claude opens the browser itself with the full link, so the Mac is not affected.

**Changes**
- engine/win32signin.js: a Claude sign-in link with no redirect_uri is opened as printed (the code is pasted); one with it is rebuilt as before. What happened to the page goes to the board log, never the link.
- web/index.html: Settings shows the link on every computer while a sign-in waits (quiet, under "Browser did not open?", where a browser should have opened; primary where none does), with Copy the link. First run already showed the link.

**Decided:** the automatic finish (no code to paste) is lost on this Claude version. The full link reaches only Claude's own opener, which Kosmos stands in for; catching it there needs a recorder program and its own measurement. Follow-up, not this fix.

**Weakest premise:** that the short link, opened, shows a code to paste. Claude prints it as the fallback for exactly that prompt; opening it from here met a bot check, so it was not followed.

**Not proven here:** a real Windows sign-in through this build. That is the check before the card closes.
