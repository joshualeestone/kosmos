# wincatch-9481: the Windows Claude sign-in finishes with no pasted code again (kosmos#9481)

**Done means:** on a Windows computer with Claude Code 2.1.332, Sign in again finishes with no code pasted, seen in a served build; and with the opener failing, #9469's path (the printed link, a pasted code) still works.

**Measured:** Claude starts the program in BROWSER with one argument, the full link with its own localhost callback (hosted Windows, 2026-11-30).

**How:** BROWSER names the shipped, signed bin\\kosmos.exe, which forwards to kosmos-cli.js (#8770). With KOSMOS_SIGNIN_PIPE set and one https argument, the CLI writes it to a one-use named pipe; the sign-in host opens it if it is Claude's and names a localhost callback. Otherwise the printed link after 6 s (the dialog's own link is on screen in that time, #9469). No new program.

**Measured with the real Claude 2.1.332 and the signed kosmos.exe in the zip's layout** (hosted Windows, run 46459171346): the full link opened in 3.1 s cold and 0.5 s warm; a remote-started sign-in opened nothing; with no kosmos.exe, or one that does nothing, the printed link opened; no argument file was left. Nothing was signed in.

**Where the link is:** kosmos.exe's command line, its argument file until the CLI deletes it, the pipe. Never in a log.

**Rejected:** a new signed program; a .cmd; rebuilding the link.

**Not covered:** a build whose bin has no kosmos.exe keeps #9469's path.

**Weakest premise:** a person finishing a sign-in through it on a real PC; that is the check before the card closes.
