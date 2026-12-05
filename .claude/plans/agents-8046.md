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
still across reads. Reaching, no agents and not updating are drawn as the iPhone words them. The list covers the board page
only for a Mac whose `/api/status` has answered with a list; before that the board page stays visible (it may be the
gate's sign-in) and the Mac is asked behind it. Under a shown list, a 401 (after the iPhone's 15 s grace), the gate's
HTML page at 200, or no cookie hands back to the board page: shown as it is when the WebView is already on that Mac,
loaded otherwise. Tapping a row opens that agent's
chat on the board, in the one WebView, over the tabs with a Close back to the list.

## Files
- `board/AgentsLogic.kt` (new, pure): `Agents.Agent`, `parseAgents`, `needsPerson`, `jsTruthy`, `tone(named)`,
  `statusWord`, `stateCopy`, `Pill` + `pill` + `pillWord`, `Presence` + `presence`, `noticeCount`,
  `noticeBubbleText`, `sorted`, `keepingOrder`, `statusRequest`, `sessionEnded`, `macCookie`, `chatUrl`,
  `macOrigin`, `isAgentSession`, `Agents.Feed` (BoardClient.refresh's rules), `Agents.TabState` with its steps
  (`pageSettled`, `afterRead`, `afterPicture`, `openChat`, `closeBoard`, `listShown`, `polls`, `backClosesBoard`),
  `prunePictures` and `sampleSize`.
- `board/AgentsPoller.kt` (new): the read loop and the picture job, sequencing those steps; network and waits injected.
- `board/BoardHttp.kt`: `BoardRequest.headers` and `BoardReply.contentType` (needed for the HTML-200 rule and the
  Mac's cookie + Sec-Fetch-Site), and a bytes fetch for pictures.
- `agents/AgentsScreen.kt` (new, Compose): the list, the row, the states, the palette, `decodeAvatar`.
- `MainActivity.kt`: thin wiring: the poller's cookie (the WebView's jar) and network, the run's lifecycle, Back, the
  board-over-tabs page, and decoding pictures off the main thread into a cache keyed by agent and picture version.
- Tests: `AgentsLogicTest.kt`, `AgentsFeedTest.kt`, `AgentsTabTest.kt`, `AgentsPollerTest.kt`.

## Ported vs left out
Ported faithfully, Swift names kept. Left out, each named in a comment where it would sit: stars (`starredFirst`,
`isStarred`, the swipe), the sort menu (`AgentSort`'s other seven orders; only the default, Last talked to, is
ported: a run's first read is ordered by `agentOrder` with it, and later reads hold rows still with `keepingOrder`
passing `AgentSort.TALKED` for newcomers; `sorted`, the older status order, is ported as Swift has it and is what
`keepingOrder` uses when no sort is given, which the app never does), the memory ring (`contextPercent`/`memBand`), the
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

## Decisions (review round 1)
- Back: while a board page is open over the Agents tab (a chat from the list, or the hand-back), Android Back closes
  it, back to the list or the board under the tab, rather than walking the WebView's history: that history's earlier
  entries are the board pages the list covered, so going back through them would show pages the person never chose.
  Elsewhere Back is not taken and behaves as before (the activity closes). `ShellLoad.backAction` is the failure
  page's own button and is not wired to system Back, so nothing competes.
- The hand-back never reloads a page already on that Mac, and an ended session before any list was shown changes
  nothing on screen: a sign-in on the gate page is never covered or thrown away (review finding 1).
- Device-only (not unit-tested): reading the cookie from CookieManager, the WebView's loadUrl and visibility, the
  lifecycle observer that sets the foreground flag, BackHandler's dispatch, and BitmapFactory decoding itself
  (its sample size is tested).
- Known follow-up: the hidden board page keeps running its own 5 s `/api/status` poll while the native list covers it,
  so the Mac is read twice as often while the list is up.

## Verified (2026-12-04 22:48, through the shared heavy queue)
`:app:testDebugUnitTest :app:assembleDebug` EXIT=0: 26 test classes, 253 tests, 0 failures, 0 errors, 0 skipped;
AgentsLogicTest (21) and AgentsFeedTest (8) present in the results; app-debug.apk built. The branch is stacked on
allowlist-8046 and is far behind origin/main by design (it opens after the shell PRs land), so it was not rebased.

## Verified after review round 1 (2026-12-05 01:10, through the shared heavy queue)
`:app:testDebugUnitTest :app:assembleDebug` EXIT=0: 28 test classes, 266 tests, 0 failures, 0 errors, 0 skipped;
AgentsLogicTest (23), AgentsFeedTest (8), AgentsTabTest (7) and AgentsPollerTest (4) present; app-debug.apk built.
