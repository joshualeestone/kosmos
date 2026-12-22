# kosmos#10334: a rotation keeps the chat's earlier pages and the reader's place

Taken 2026-12-07 08:0x CST at 805a0550cf (challenge 12, the converged code; the branch's own patch is unchanged at
later heads) on a read-only boot of the `moto-g-play-2024-api35` AVD (Android 15; port 5590), through
tools/queued-heavy.sh, from the debug-only `ChatFixtureActivity --es show earlier`: a real ChatPoller against a fake Mac
(no sign-in, no real Mac), 430 messages numbered from the oldest, the latest 30 read as the window and earlier pages
served 200 at a time. Rotated with `settings put system user_rotation`. No crash in the log across the run.

Taken before kosmos#11678, when a rotation made the activity again. Since then a rotation is handled in place, so
this run's path (the saved place restored) is reached by a system text-size change instead (a light/dark switch is
handled in place too).

| Shot | What it shows |
|---|---|
| light-landed | an earlier page loaded at the top (Message 400 above Message 401) before any rotation |
| light-before, light-landscape, light-back | the reader scrolled into the loaded history: Message 405 first on screen in portrait, still first in landscape, still first back in portrait, with the earlier page still loaded |
| light-air-landed | rotated while a page was on its way: it landed once in landscape (one ask in the fixture's log) with Message 401 kept below it |
| light-end-before, light-end-landscape | at the newest message with new ones arriving: still at the newest in landscape, and new messages (431 to 433) followed down |
| light-grow-rotated | a message arrived across the rotation while the reader was mid-history: Message 356 still first on screen, and the New messages capsule up |

Not shown: closing and opening the chat (the fixture keeps one chat open; that an opening starts with no pages is the
poller's `reopen()`, unit-tested, and the screen's opening rule, `isRecreation` and `chatLeft`, unit-tested as rules),
and a restored chat refused under a board page (the fixture has no board; reasoned from the code).
