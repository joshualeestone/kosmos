# signintail-clean: the sign-in screen's last lines are cleaned the same way on every platform

Asked for by Splinter, 2026-12-03 22:19 CST. No card; this pull request is the record.

## What it does

When a Claude sign-in gets stuck, the driver keeps the last lines of the sign-in screen and the board shows them.
The Windows host cleaned what its `capture()` answers (Anthropic credentials, and every piece of a code that was
typed). The tmux host, used on Mac and Linux, did not.

Both hosts now clean with one function, `cleanCaptured` in `engine/win32signin.js`:

- the Windows host calls it where it called `redactSentPieces` (it adds the credential pass a second time, which
  changes nothing);
- the tmux host calls it on what `capture-pane` answers, and remembers the pieces of each code before typing it.

One function and not a second copy, so the two cannot drift again. A test pins that `connect.js` holds no
replacement text of its own and cleans in exactly one place.

## Calls

- Cleaned at `capture()`, not where the last lines are stored: it is where the Windows host cleans, and every later
  reader (the screen classifier, the kept lines) then sees the same text on both platforms.
- The pieces are forgotten when a new sign-in window opens, as the Windows session's are.
- A code shorter than eight characters is not looked for, on either platform (the existing rule; real codes are far
  longer).

## Rejected

- Cleaning in `becomeStuck` only: one place less to pass through, but the Mac classifier would keep reading text the
  Windows one never sees.

## Weakest premise

That replacing a typed code in the screen text does not change what the Mac driver decides next. The Windows driver
has always read cleaned text through the same classifier, and the 174 existing sign-in tests pass unchanged; no real
sign-in was run (by instruction: none is to be spent on this).

## Not measured

No real sign-in, on any platform.
