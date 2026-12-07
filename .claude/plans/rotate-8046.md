# rotate-8046: the Android chat keeps its earlier pages and the reader's place across a rotation (kosmos#10334)

Stacked on older-8046 (#8046 slice B). Addresses #10334.

## Finished looks like

- After a rotation, the earlier pages loaded before it are still shown and the reader is at the same message.
- Closing and opening the chat still starts with no earlier pages, at the newest message.
- Checked on the emulator (the debug fixture's `--es show earlier`) at a rotation with a page loaded, with a page in the
  air (it lands once and the reader stays on their message), at the newest message (still there after it), and with a
  message arriving across it (same first message, capsule up). A restored chat refused under a board page, then
  opened, is reasoned from the code (chatLeft, tested as a rule), not run: the fixture has no board.

## Decisions

- A rotation is told from an opening by the opening's id saved with the screen (`rememberChatOpening`): only a restore
  that brings back the poller's own current `chatOpening` is a recreation; anything else runs `reopen()`. Rejected: a
  bare saved marker, since a restored value nobody drew (a restored chat refused under a board page) would be taken by
  the next chat opened, of any agent. The id also makes a poller made again after the process ended an opening.
- Nothing of the poller is reset on a rotation: the earlier pages, an armed choice, the unsure mark and the press line all
  stay, as the iPhone's view outlives a rotation. Slice A1 cleared the armed choice on a rotation only because a rotation
  was an opening; rejected: keeping that, since it is the same gap this card closes.
- The reader's place is the list's own saved state (`rememberLazyListState` is saveable: index and offset), which is
  right because the lines are the same after a rotation. The screen's `opened` and `unseen` are saved too, keyed on the
  poller's opening id (`State.chatOpening`, a new UUID on each `reopen()` and on a new poller), so a process started
  again (a new poller, nothing kept) opens at the newest message rather than at a saved index into other lines.
- The follow-down's first run after a rotation counts what is shown (its bookkeeping is not saved) and scrolls nothing,
  except for a reader who was at the newest message (below).
- The place is also saved by the key of the first message on screen (read from the layout when the state is saved) and
  put back on the first composition after a restore: an earlier page goes on across a rotation (the poller's scope) and
  can land meanwhile, which would move the list's saved index under the reader.
- A reader at the newest message (by the follow-down's own loose test) when the state is saved is followed back to it
  after the restore (the other shape can cut the lines differently); a message that came during the rotation is offered
  with the capsule (the newest shown is saved too). Rejected: the first message's place alone, which leaves a reader who
  was at the end above the newest lines with nothing saying so.
- The capsule's clearing waits for a layout: before the first one after a restore, the list reads as "at the end" for
  want of lines and would clear a saved capsule.
- The debug fixture runs its pages in a scope kept with its poller, as the app's run in `ChatPollers.scope`, so a
  rotation with a page in the air is the app's case.

## Weakest part

The Compose side (the marker, the saved keys, the first follow-down run) has no automated test: the build has no
Compose UI test support. The poller side is tested (`eachOpeningHasItsOwnIdAndPagesStayUntilOne`); the rest is checked
on the emulator, a page in the air across a rotation included; the decision itself (`isRecreation`) is tested. A
restored value left unused stays in the saved state (and, across process deaths, a few such entries pile up, a few bytes
each); the opening id keeps it from matching another chat, and the Agents host opens a chat's poller anew whenever that
chat stops being the open one (refused on restore, closed before it was drawn, or closed by the person), so the leftover
cannot match it either. A recreation keeps the chat open and reopens nothing.
Out of scope: a chat left open under another tab (a board page clears the chat) is not drawn, so a rotation there saves no opening and
it opens at the newest message when drawn again, as before this change (the card is about the chat on screen).

## Verified

- Gradle `:app:testDebugUnitTest :app:assembleDebug` through tools/queued-heavy.sh at 805a0550cf (the last code change,
  on older-8046's converged code; 2026-12-07 08:0x CST): TALLY 702 tests, 0 failures, 0 errors, 0 skipped.
- Emulator (read-only moto-g-play-2024-api35, Android 15, port 5590, headless), same queued turn: with a page loaded,
  Message 405 first on screen before, in landscape and back (pages still loaded); a page in the air across a rotation
  landed once (one ask) with Message 401 kept; at the newest message, still there in landscape and new messages
  followed; a message arriving across a rotation kept Message 356 first and raised the capsule; FATAL 0. Shots in
  android/evidence/rotate-8046.
- Not run: closing and opening the chat in the fixture (unit-tested: reopen, isRecreation, chatLeft), a restored chat
  refused under a board page (reasoned), dark mode as the recreation (the same path as a rotation).
