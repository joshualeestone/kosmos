# signinraw-11159: a failed Claude sign-in says what happened and what to press, not a program's error (kosmos#11159)

Seen on a throwaway board while testing #3326: the sign-up screen showed `no server running on /private/tmp/tmux-501/...`
under "the sign-in closed before Claude finished".

## Finished looks like
A person whose Claude sign-in fails reads only Kosmos's or Claude's own words, and what to do next. The program's line is
in the board's log, with typed codes and credentials cleaned out.

## Change
- `engine/connect.js` `becomeStuck(owner, because, tail, tech)`: `tail` is for the person, `tech` goes to the board's log
  (`logStuck`, through `stuckTail`) and is never stored or served. Every caller that passed tool output now passes it as
  `tech`: the window closing (both arms), the window not opening, the code not typed, Claude's setup step, the missing
  program's path, an unplanned error. Those reasons now name the next step ("Try again ...").
- `installClaudeCode` answers `{ message, detail, tech }`. A download error with a system code is logged, and what to do
  (`downloadErrorWords`) goes in `message`, which both sign-in screens show. Our own sentences go there too, with "Try
  again in a few minutes", except the ones trying again cannot fix (no build) or that say what to install.
- `techOf(res)`: a failed program's last lines plus its code, signal or timeout (never error.message, which repeats the
  command line). `logStuck` also cuts a web address's query and e-mail addresses.
- Windows: "Login failed: <reason>" on stderr becomes "Claude said the sign-in failed. Try again ..."; the reason is logged.
- `web/index.html`: the reason is drawn as a sentence (`pjSentence`), since it can now be two.

## Decided
- Claude's own screen text stays on the panel ("a screen we do not recognise"): it is addressed to the person.
- Not here, listed on the card: the board's "could not look" message joins the server's `detail` on purpose
  (web.status-detail.test.js).
- A stuck record stored by an earlier version keeps its old `tail` until the next try. Weakest part of this: somebody
  who updates while stuck still reads the old line once. Not worth a rewrite of stored state.

- The Windows host's own start sentences (connect.win32signin.test.js pins them) keep their wording: the card under them
  already gives the way through on Windows (the PowerShell line, or how to install Claude Code), which is not "Try again".
- The two "no home directory we can resolve" sentences stay on screen: they are ours, and only a container's owner meets them.

## Review round 1 (opus)
No blockers. Fixed: raw text after "Login failed" on Windows; download advice missing in Settings and for other error
codes; the log losing a missing program's or a timeout's cause; the install and unplanned arms' log untested; a link's
query and an e-mail address in the log. Kept, with reasons above: the Windows start sentences, the two home sentences.

## Review round 2 (sonnet)
No blockers. Fixed: the log's clean-up was slow on one very long line (now cut to 4000 characters first, never through a
key); the watcher's own error was dropped (now logged); "Login failed" is matched anywhere on the line; "window" is gone
from the closed sentence, because neither Windows nor the Mac shows one. Kept: "Try again" in Settings, whose button is "Start
the sign-in": it is an instruction, not a button's name there, and that panel's own fallback already says "you can try
again". Kept: "Check that this computer is online" for a refused or cut connection, the first thing to check either way.

## Review round 3 (opus)
No blockers. Fixed: our own download sentences never reached Settings (now in `message`); a full disk during Claude's
setup says so; a proxy's password, a bearer token and control characters in the log; write-refused and certificate
errors have their own advice; "or use Terminal" is gone from the watcher's sentence (#996).

## Review round 4 (sonnet)
No blockers. Fixed: more secret shapes cut from the log (Basic, `state=`/`code=`/`token=` without https); a cut between a
label and its token; a setup step that could not start for a full disk; three cryptic download sentences; a test line
that could never fail.

## Review round 5 (opus): converged
No blockers, warnings or conventions. Fixed: a comment's function name. Left: rarer secret shapes in the log (Claude's own
keys start sk-ant- and are always cut, and typed codes are cut by what was typed); `code=1` printed by a program is cut
(Kosmos's own endings are not written that way); two test stubs keep an older sentence nothing checks.

## Checks
engine/connect.test.js (#11159 arms), connect.install-997, connect.win32signin, server.connect, and
docs/browser-checks/render-connect-linux-stuck-5449.js arm 4. Shots: `firstrun-claude-stuck-11159`.
