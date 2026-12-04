# signintail-clean: the sign-in screen's last lines are cleaned the same way on every platform

Asked for by Splinter, 2026-12-03 22:19 CST. No card; this pull request is the record.

## What it does

When a Claude sign-in gets stuck, the driver keeps the last lines of the sign-in screen and the board shows them.
The Windows host cleaned what its `capture()` answers (Anthropic credentials, and every piece of a code that was
typed).

The kept lines are now cleaned on every platform with one function, `cleanCaptured` in `engine/win32signin.js`:

- the Windows host calls it where it called `redactSentPieces` (it adds the credential pass a second time, which
  changes nothing);
- `connect.js` calls it through `stuckTail` in the two places the kept lines pass: where a stuck record is stored,
  and where it is answered. The tmux host
  remembers the pieces of each code before typing it, and forgets them when a new sign-in window opens.

One function and not a second copy, so the two cannot drift again. A test pins that `connect.js` holds no
replacement text of its own and that no kept `tail` is written or answered without `stuckTail`.

## Calls

- **Cleaned where the lines are kept, not at the tmux `capture()`.** My first version cleaned at capture, as the
  Windows host does. Review 1 showed why that is wrong on a Mac: the sign-in link is wrapped over several pane
  lines, the pasted code's second half is the link's own state value, and a replacement on a continuation line cut
  the link the driver reads short. The Windows link is one line and is dropped whole by an existing check. So the
  tmux capture is answered as it is, and what the driver decides on a Mac is unchanged by this pull request.
- A code shorter than eight characters is not looked for, on either platform (the existing rule; real codes are far
  longer).

## Known limits

- Whole pieces only on the tmux side: a typed code that the screen itself breaks across two lines is not matched.
  At the pane's 220 columns a code fits on one line.
- Storing the record is pinned by reading the source; answering it is tested by behaviour.

## Weakest premise

That the last lines are the only screen text that leaves the driver. Read: the only other field taken from the
screen is the sign-in link, which is shown to the person anyway and is the same on Windows. No real sign-in was run (by instruction: none is to be spent on
this).

## Review round 1

One major, above (the cut link), fixed by moving the cleaning. Minors left as known limits. Each new test was run
against a mutation and went red: answered raw, stored raw, cleaned at capture, pieces never forgotten.

## Review round 2

Nothing above minor; the loop ends. Taken: a comment that still described cleaning at the capture; a claim about
records stored earlier that the code does not keep (after a restart the typed pieces are no longer in memory, so
only credentials are replaced in such a record; the next sign-in overwrites it); a brittle source pin replaced by
one that lists the three places a `tail` is set.

## Not measured

No real sign-in, on any platform.
