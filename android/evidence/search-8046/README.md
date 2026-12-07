# Search in the conversation (kosmos#8046 audit item 7): device check

**Where:** a private, read-only emulator (moto-g-play-2024-api35, Android 15, SDK 35) on port **5600**, booted through
`queued-heavy.sh` and stopped through its own console (`adb emu kill`). **No account was signed in**: every screen is the
debug `ChatFixtureActivity` (fixed rows or a fake Mac, no Mac and no network). Code: search-8046 at a10a9f181d, before the rebase onto C2 part 1 (#10388); what came after is listed under "Not covered here" and in the reply-lines section below.

| Shot | What it shows |
|---|---|
| 01-conversation | the magnifier in the top bar |
| 02-row-open | the search row open, empty, the whole conversation still shown |
| 03-draft | "draft": only the three rows holding it, with their day lines; the failed phone send is hidden |
| 04-nomatch | "zebra": "Nothing here matches "zebra". Clearing the search brings the conversation back." |
| 05-after-back | Android Back (after the keyboard's own Back) put the search away; the chat stayed open, whole, with the failed send back |
| 06-sent-while-searching | a send while searching: "Once it arrives, your message shows only if it matches the search." |
| 07-rotated | rotated while searching: the words, the filter and the line kept, at the newest match |
| 08-closed | the cross: the whole conversation back at the newest message |
| 09-edited | 430-message fake Mac: words edited from "Message 41" to "Message 42" after scrolling up; a new list at the newest matches, no "New messages" capsule |
| 10-ended-at-newest | ending that search lands on Message 430, the newest |
| 11-question | a live question with its three buttons |
| 12-question-kept | "printer" keeps the question: its buttons stay |
| 13-question-dropped | "newsletter" drops it: no buttons anywhere |

**No earlier page while searching:** with the empty row open, twelve swipes to the top of the latest 30 messages asked
the fake Mac for no earlier page (logcat tag KosmosFixture: 0 lines). Control: the same swipes after the search ended
asked for one at once (`older before=400`), so the zero is a real reading.

**Not covered here:** an older unanswered question losing the live one's buttons needs a thread with two asks, which no
fixture draws; ChatSearchTest covers it with naive controls.

## Reply lines while searching (after the rebase onto C2 part 1)

Same emulator (read-only, port **5600**, **no account signed in**), code at search-8046 f6a2ca20d8, the fixture's
`--es show replies` and `--es show earlier`:

| Shot | What it shows |
|---|---|
| 15-photo | "photo": two replies whose originals do not match still name them ("Dana: Here are the two drafts...", "You: Thanks, I prefer the short one."), looked up in the whole conversation |
| 16-short | "short": Dana's reply now sits right under its original; its line still shows (none is hidden while searching) |
| 17-edited | 430-message fake Mac, words edited after scrolling up: a new list at the newest matches, no "New messages" capsule |
| 18-ended | ending that search lands on Message 430, the newest |

"Try again" placement and the blank-screen case (no rows, only sends hidden) have no fixture; ChatSearchTest covers
them with naive controls.
