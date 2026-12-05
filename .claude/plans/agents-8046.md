# agents-8046: Android native Agents list (kosmos#8046 slice 2)

## Why
The Android app's Agents tab is the default tab and is meant to be native (`shell/AppTabs.kt`), but today it shows
the board WebView. The iPhone has a native Agents list (`ios/Kosmos/AgentsView.swift`, kosmos#6838 / #7342). This
ports that list to Android, stacked on `allowlist-8046`.

## What finished looks like
With the board WebView on one of the person's computers and its gate cookie in the WebView's cookie jar, the Agents
tab shows a native list: a row per agent with picture (or first letter), presence dot, name, role line, status pill
(only where the iPhone shows one) and notice bubble, in the board's light and dark colours. It reads
`GET <mac>/api/status` every 5 s while the tab is on screen and the app is in front, and stops otherwise. Rows hold
still across reads. Reaching, no agents and not updating are drawn as the iPhone words them. A 401 (after the
iPhone's 15 s grace) or the gate's HTML page at 200 hands back to the board page. Tapping a row opens that agent's
chat on the board, in the one WebView, over the tabs with a Close back to the list.

## Files
- `board/AgentsLogic.kt` (new, pure): `Agents.Agent`, `parseAgents`, `needsPerson`, `jsTruthy`, `tone(named)`,
  `statusWord`, `stateCopy`, `Pill` + `pill` + `pillWord`, `Presence` + `presence`, `noticeCount`,
  `noticeBubbleText`, `sorted`, `keepingOrder`, `statusRequest`, `sessionEnded`, `macCookie`, `chatUrl`,
  `macOrigin`, `isAgentSession`, and `Agents.Feed` (the poll's state machine: BoardClient.refresh's rules).
- `board/BoardHttp.kt`: `BoardRequest.headers` and `BoardReply.contentType` (needed for the HTML-200 rule and the
  Mac's cookie + Sec-Fetch-Site), and a bytes fetch for pictures.
- `agents/AgentsScreen.kt` (new, Compose): the list, the row, the states, the palette.
- `MainActivity.kt`: tracks the Mac the WebView is on, polls while Agents is shown, the board-over-tabs page.
- Tests: `AgentsLogicTest.kt`, `AgentsFeedTest.kt`.

## Ported vs left out
Ported faithfully, Swift names kept. Left out, each named in a comment where it would sit: stars (`starredFirst`,
`isStarred`, the swipe), the sort menu (`agentOrder` and `AgentSort`; the first list uses the older status order
`sorted`, which `keepingOrder` uses when no sort is chosen), the memory ring (`contextPercent`/`memBand`), the
notification ask, the native chat (`ChatView`), chat close/reopen notes (kosmos#8055), the `+` and the empty
state's Make an agent button (slice 2b), kept pictures on disk (kosmos#7677: pictures are held in memory only),
the Mac switcher, `macRefused` after two session ends in 30 s (the board page handles the re-sign-in), and the
"last heard" clock in the not-updating line.

## How it is verified
Unit tests (JVM) for every pure rule, including the Swift comments' cases: a red pill never says Idle or Working,
the guide counts nothing, 99+, HTML 200 is a session ended, a 2xx JSON that is not the list is only a miss, 401
grace, three misses mark the list not updating, rows hold still. `:app:testDebugUnitTest :app:assembleDebug`
through the shared heavy queue. Not run on a device or emulator: the cookie read from the WebView's jar, the
`?tab=detail&agent=` route opening the chat, and the lifecycle stop are reasoned from source only.

## Verified (2026-12-04 22:48, through the shared heavy queue)
`:app:testDebugUnitTest :app:assembleDebug` EXIT=0: 26 test classes, 253 tests, 0 failures, 0 errors, 0 skipped;
AgentsLogicTest (21) and AgentsFeedTest (8) present in the results; app-debug.apk built. The branch is stacked on
allowlist-8046 and is far behind origin/main by design (it opens after the shell PRs land), so it was not rebased.
