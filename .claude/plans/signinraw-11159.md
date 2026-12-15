# signinraw-11159: a failed Claude sign-in says what happened and what to press, not a program's error (kosmos#11159)

Seen on a throwaway board while testing #3326: the sign-up screen showed `no server running on /private/tmp/tmux-501/...`
under "the sign-in window closed before Claude finished".

## Finished looks like
A person whose Claude sign-in fails reads only Kosmos's or Claude's own words, and what to do next. The program's line is
in the board's log, with typed codes and credentials cleaned out.

## Change
- `engine/connect.js` `becomeStuck(owner, because, tail, tech)`: `tail` is for the person, `tech` goes to the board's log
  (`logStuck`, through `stuckTail`) and is never stored or served. Every caller that passed tool output now passes it as
  `tech`: the window closing (both arms), the window not opening, the code not typed, Claude's setup step, the missing
  program's path, an unplanned error. Those reasons now name the next step ("Try again ...").
- `installClaudeCode` answers `{ message, detail, tech }`. A download error with a system code is logged, and the person
  reads `downloadErrorWords` (offline, out of space, or nothing). Our own download sentences carry no code and still show.
- `engine/win32signin.js` `capture()`: adds `said`, Claude's own "Login failed: ..." sentence, which stays on screen.
- `web/index.html`: the reason is drawn as a sentence (`pjSentence`), since it can now be two.

## Decided
- Claude's own screen text stays on the panel ("a screen we do not recognise"): it is addressed to the person.
- Not here, listed on the card: the board's "could not look" message joins the server's `detail` on purpose
  (web.status-detail.test.js).
- A stuck record stored by an earlier version keeps its old `tail` until the next try. Weakest part of this: somebody
  who updates while stuck still reads the old line once. Not worth a rewrite of stored state.

## Checks
engine/connect.test.js (#11159 arms), connect.install-997, connect.win32signin, server.connect, and
docs/browser-checks/render-connect-linux-stuck-5449.js arm 4. Shots: `firstrun-claude-stuck-11159`.
