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
HTML page at 200, or no cookie hands back to the board page: the Mac loaded afresh over the tabs, read on underneath,
and taken down again when the Mac answers with a list. Tapping a row opens that agent's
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
- `agents/AgentsHost.kt` (new, review 2): `rememberAgentsPoller` (the poller's network and the WebView's cookie jar)
  and `AgentsHost` (the run's lifecycle, Back, decoding pictures off the main thread into a cache keyed by agent and
  picture version, and the list).
- `MainActivity.kt`: the board WebView and the board-over-tabs page with Close; its loader and error pane read the
  poller's `TabState.load`. `shell/BoardWeb.kt`: `onPageUrl` also says whether the main-frame load failed.
  `board/BoardLogic.kt`: `Board.isCookieToken`, the one cookie-value rule for keeping and sending the gate session.
- Tests: `AgentsLogicTest.kt`, `AgentsFeedTest.kt`, `AgentsTabTest.kt`, `AgentsPollerTest.kt`.

## Ported vs left out
Ported faithfully, Swift names kept. Left out, each named in a comment where it would sit: stars (`starredFirst`,
`isStarred`, the swipe), the sort menu (`AgentSort`'s other seven orders; only the default, Last talked to, is
ported: a run's first read is ordered by `agentOrder` with it, and later reads hold rows still with `keepingOrder`
passing `AgentSort.TALKED` for newcomers; `sorted`, the older status order, is ported as Swift has it and is what
`keepingOrder` uses when no sort is given, which the app never does), the memory ring (`contextPercent`/`memBand`), the
notification ask, the native chat (`ChatView`), chat close/reopen notes (kosmos#8055), the `+` and the empty
state's Make an agent button (slice 2b), kept pictures on disk (kosmos#7677: pictures are held in memory only),
the Mac switcher, `macRefused` after two session ends in 30 s (the board page handles the re-sign-in), the
"last heard" clock in the not-updating line, and the Mac's name in the Unreachable state (it reads "Your Mac"
rather than naming the computer).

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
- (Its first half superseded in review round 3, finding 14: the hand-back now always reloads.) The hand-back never
  reloads a page already on that Mac, and an ended session before any list was shown changes
  nothing on screen: a sign-in on the gate page is never covered or thrown away (review finding 1).
- Device-only (not unit-tested): reading the cookie from CookieManager, the WebView's loadUrl and visibility, the
  lifecycle observer that sets the foreground flag, BackHandler's dispatch, and BitmapFactory decoding itself
  (its sample size is tested). Also `UrlBoardNet.fetchBytes`' two size-cap branches (over the cap by Content-Length,
  and over it part way through the read): they need a real HttpURLConnection, so only what `pictureAfter` does with
  an `oversize` answer is unit-tested (review round 4, finding 20).
- Device check: Close over the hand-back changes nothing visible (the gate page stays, only the Close row goes).
- Device check: leaving the Agents tab by any route other than a tab press (the app sent to the background and back,
  a deep link, a notification) while a chat or the hand-back is open over the tabs (review round 8, finding 31).
- Device check: TalkBack reads the row (its label) and its click label, "Opens the chat".
- Known follow-up: the hidden board page keeps running its own 5 s `/api/status` poll while the native list covers it,
  so the Mac is read twice as often while the list is up.

## Decisions (review round 2)
- Finding 6: the board WebView's loader and error moved from `BoardHost` locals into `TabState.load` (`loadStarted`,
  `loadFailed`, `loadFinished`). Closing a board page (`closeBoard`) and the list coming up (`afterRead` setting the
  list's Mac where there was none) clear both; a tapped chat and the hand-back's reload set the loader. The WebView
  still holds the failed page after Close; reloading it is not done here.
- Finding 7: `BoardWebViewClient` marks a main-frame load failed (`onReceivedError`) until the next `onPageStarted`
  and passes that to `onPageUrl`. `pageSettled` moves `seenMac` only on a Mac's page that loaded; a failed load or any
  other page (sign-in page, about:blank) keeps it. (Superseded in round 3: `pageUrl` was removed.) `pageUrl` records a failed load as null and other pages as they
  are, so the hand-back reloads the Mac instead of showing a failed or blank page.
- Finding 8: `Feed.start(now)` carries on the run before when its list was read less than `pollEveryMs` ago and is not
  marked not answering; otherwise it starts afresh as before. The tab bar calls `closeBoard` only with a board page
  open, and `closeBoard` returns the same state when none is.
- Finding 9: `BoardBytes.oversize`: `fetchBytes` returns it without reading when Content-Length is over the cap, and
  when the read runs past it. `pictureAfter(..., oversize = true)` settles that version at once (no failure count), and
  an older picture stays shown.
- Finding 10: kept narrow. The gate mints 16 random bytes in base64url without padding (kosmos-relay gate.rs
  `mint_entry`, 22 characters of A-Z a-z 0-9 - _), which the narrow rule accepts; widening to the RFC 6265 set would
  admit values the app never stores. One rule, `Board.isCookieToken`, now serves both `Board.sessionCookie` (what is
  kept) and `Agents.macCookie` / `statusRequest` (what is sent), and a test ties the two together.
- Finding 11: the Agents wiring moved to `agents/AgentsHost.kt`. `MainActivity.kt` keeps its import block, the
  `BoardHost` body above `Scaffold` and the WebView factory in place, so the attach-8046 edits (an import, the
  `chromeClient` line in `BoardHost`, `webChromeClient` in the factory) apply where they did.
- Nits: the name collator is pinned to `Locale.ROOT` (the iPhone compares with `locale: .current`, case and diacritic
  insensitive; ROOT gives the same order except for locale-specific tailorings, and keeps the order the same on every
  phone and in the tests). `parseAgents`'s deliveryStall line names BoardLogic.swift as its source.

## Decisions (review round 3)
- Finding 13: `closeBoard(state, agentsTab)` clears the board page's loader and error only when the list then covers
  the page (`listShown` after the close). A failed hand-back closed with no list yet, or a failed chat closed by
  pressing another tab, keeps its error pane and Retry, since the failed page is what is in view.
- Finding 14: the hand-back now always loads the Mac afresh. It is reached only under a shown list (with no list an
  ended session changes nothing, so a sign-in on the visible gate page is left alone), and the page under the list was
  hidden, so nobody was mid sign-in there and its session has just ended. That left `Effect.ShowBoard` and
  `TabState.pageUrl` with no reader, so both were removed, and `afterRead` lost its unused `coordinatorHost`.
  `pageSettled` still moves `seenMac` only on a Mac's page that loaded (finding 7).
- Finding 15: a picture answer with status 0 (no answer) leaves the held picture as it was and is asked again on the
  next read, uncounted, as `BoardClient.fetchPictures`' `continue`.
- Finding 16: `android/README.md` has a short "Native Agents tab" section pointing here for what is not device-verified.
- Nits: `sampleSize` also halves until the long side is at most `pictureMaxSidePx` (2048), so an extreme shape is not
  decoded at full length (the short-side rule alone gave 1 for 100000 x 40). `applyEffect` only loads the URL; the
  steps that return `LoadBoard` set the loader themselves. `AgentsHost` uses `androidx.lifecycle.compose.LocalLifecycleOwner`,
  already on the classpath through Compose UI 1.7.3 (`lifecycle-runtime-compose` 2.8.3), so no dependency was added.
  The avatar letter is the name's first code point (`firstLetter`). The images KDoc no longer names `MainActivity`.

## Decisions (review round 4)
- Finding 18: `TabState.handBack` says the board page over the tabs is the hand-back, not a chat the person opened.
  `polls` keeps reading under the hand-back (not under a chat), and the hand-back step no longer ends the loop. While
  the Mac still answers with an ended session nothing changes (no list, so no reload: no loop). The first list read
  takes the hand-back down (`boardOver` false) and shows the list, as BoardClient.refresh does when the Mac answers
  again. A chat opened by a row tap is never taken down by a read, including one opened after a hand-back. The Close
  row stays over the hand-back, so the person can still close it by hand.
- Finding 20: the two `fetchBytes` size-cap branches are named in the device-only list above and in the README.
- Nit: `sorted` lower-cases names with `Locale.ROOT`, as the collator.

## Decisions (review round 5)
- Stale prose from earlier rounds deleted or corrected: the README's Reading bullet (now naming the hand-back tests),
  the definition of done above (the hand-back always reloads), AgentsPollerTest's class KDoc, AgentsHost's KDoc.
- `Agents.nextMac` and its test were deleted: nothing in main called it, and `pageSettled` is tested.
- `UrlBoardNet.fetchBytes` maps the "No authentication challenges found" IOException to 401, as `send` does, through
  the shared `UrlBoardNet.thrownStatus`, which `BoardHttpThrownStatusTest` drives off device.
- `parseAgents` drops a row that is not an object and keeps the rest, where Swift's parseAgents rejects the whole
  body: deliberately more lenient, so one bad row does not empty the list.

## Decisions (review round 6)
- Finding 23: no cookie in the jar for a read is read as a 401, so it shares the 401's grace clock and its
  listed-in-this-run rule (`AgentsTabTest.aMissingCookieGetsThe401Grace`).
- Finding 25: `Agents.tabPressReachesBoard`, judged before the press, keeps a tab press from running the board's tab
  JS when the page it closes is the hand-back (`AgentsTabTest.aTabPressClosingTheHandBackDoesNotPressTheBoard`).
- Nits: `UrlBoardNet.send` caps a body at 5 MB (Content-Length first, then the shared `readCapped`), over the cap
  being status 0 (`BoardHttpThrownStatusTest.aBodyOverTheCapIsNotRead` drives `readCapped`; the Content-Length check
  is device-only). `afterRead`'s doc says an answer from a Mac no longer the target stops the run. AgentsHost's first
  KDoc line is wrapped.
- Deferred by the reviewer: a text/html picture answer counting as a miss (iPhone parity) and the avatar letter's
  upper-casing (iPhone parity).

## Decisions (review round 7)
- Finding 26 (blocker): `parseAgents` keeps one row per session, the first, so every later step sees unique sessions
  and the list's keys cannot repeat (`AgentsFeedTest.aSessionListedTwiceIsOneRow`; `keepingOrderHoldsRowsStill`
  still passes).
- Finding 27: with a chat the person opened over the tabs, `afterRead` returns the state unchanged and stops the run,
  whatever the answer (`AgentsTabTest.anEndedReadLandingOverAChatChangesNothing`: the gate page at 200, a 401 past
  the grace, no cookie). An answer landing while another tab is selected cannot be told apart in `afterRead`, which
  does not know the tab; that run is cancelled by the tab change, and the race is not covered.
- Finding 28: row keys are `Agents.rowKey` ("agent:" + session) and the banner's is `Agents.bannerKey`
  (`AgentsFeedTest.noSessionCanTakeTheBannersKey`).
- Finding 29: `thrownStatus`'s KDoc sits above `thrownStatus`.
- Nits: the poller's `cookie` is a suspend function and the app reads CookieManager inside `Dispatchers.IO`. The
  5 MB body cap in `send` applies to every `send` caller (sign-in and the Macs list as well as `/api/status`).

## Decisions (review round 8)
- Finding 30: the picture job reads the cookie per picture request, and a picture with no cookie at that moment is
  skipped uncounted (`AgentsPollerTest.eachPictureReadsTheCookieAtItsOwnRequest`,
  `AgentsPollerTest.aPictureWithNoCookieAtItsRequestIsSkippedUncounted`).
- Finding 31: deferred to the device; it is in the device-check list above.
- Nits: `UrlBoardNet.maxBodyBytes` is a companion const and `fetchBytes`' default is it. AgentsPollerTest's wait loops
  run under `withTimeout(5_000)`. AgentRow sets its role and its "Opens the chat" click action inside
  `clearAndSetSemantics`, so they do not depend on the order of `clearAndSetSemantics` and `clickable`; TalkBack is
  in the device-check list. The README's note that the body cap covers every `send` caller was already there.

## Verified (2026-12-04 22:48, through the shared heavy queue)
`:app:testDebugUnitTest :app:assembleDebug` EXIT=0: 26 test classes, 253 tests, 0 failures, 0 errors, 0 skipped;
AgentsLogicTest (21) and AgentsFeedTest (8) present in the results; app-debug.apk built. The branch is stacked on
allowlist-8046 and is far behind origin/main by design (it opens after the shell PRs land), so it was not rebased.

## Verified after review round 1 (2026-12-05 01:10, through the shared heavy queue)
`:app:testDebugUnitTest :app:assembleDebug` EXIT=0: 28 test classes, 266 tests, 0 failures, 0 errors, 0 skipped;
AgentsLogicTest (23), AgentsFeedTest (8), AgentsTabTest (7) and AgentsPollerTest (4) present; app-debug.apk built.

## Verified after review round 2 (2026-12-05 02:36, through the shared heavy queue)
`:app:testDebugUnitTest :app:assembleDebug` EXIT=0: 28 test classes, 275 tests, 0 failures, 0 errors, 0 skipped;
AgentsLogicTest (25), AgentsFeedTest (8), AgentsTabTest (12) and AgentsPollerTest (6) present; app-debug.apk built.

## Verified after review round 3 (2026-12-05 03:49, through the shared heavy queue)
`:app:testDebugUnitTest :app:assembleDebug` EXIT=0: 28 test classes, 279 tests, 0 failures, 0 errors, 0 skipped;
AgentsLogicTest (27), AgentsFeedTest (8), AgentsTabTest (14) and AgentsPollerTest (6) present; app-debug.apk built.

## Verified after review round 4 (2026-12-05 03:53, through the shared heavy queue)
`:app:testDebugUnitTest :app:assembleDebug` EXIT=0: 28 test classes, 281 tests, 0 failures, 0 errors, 0 skipped;
AgentsLogicTest (27), AgentsFeedTest (8), AgentsTabTest (16) and AgentsPollerTest (6) present; app-debug.apk built.

## Verified after review round 5 (2026-12-05 03:58, through the shared heavy queue)
`:app:testDebugUnitTest :app:assembleDebug` EXIT=0: 29 test classes, 282 tests, 0 failures, 0 errors, 0 skipped;
AgentsLogicTest (27), AgentsFeedTest (7), AgentsTabTest (16), AgentsPollerTest (6) and BoardHttpThrownStatusTest (2)
present; app-debug.apk built.

## Verified after review round 6 (2026-12-05 04:03, through the shared heavy queue)
`:app:testDebugUnitTest :app:assembleDebug` EXIT=0: 29 test classes, 285 tests, 0 failures, 0 errors, 0 skipped;
AgentsLogicTest (27), AgentsFeedTest (7), AgentsTabTest (18), AgentsPollerTest (6) and BoardHttpThrownStatusTest (3)
present; app-debug.apk built.

## Verified after review round 7 (2026-12-05 04:12, through the shared heavy queue)
`:app:testDebugUnitTest :app:assembleDebug` EXIT=0: 29 test classes, 288 tests, 0 failures, 0 errors, 0 skipped;
AgentsLogicTest (27), AgentsFeedTest (9), AgentsTabTest (19), AgentsPollerTest (6) and BoardHttpThrownStatusTest (3)
present; app-debug.apk built.

## Verified after review round 8 (2026-12-05 04:16, through the shared heavy queue)
`:app:testDebugUnitTest :app:assembleDebug` EXIT=0: 29 test classes, 290 tests, 0 failures, 0 errors, 0 skipped;
AgentsLogicTest (27), AgentsFeedTest (9), AgentsTabTest (19), AgentsPollerTest (8) and BoardHttpThrownStatusTest (3)
present; app-debug.apk built.

## Merge with android-shell-8046
- Merged, not rebased (chat-8046 and rooms-8046 are built on this branch's commits): android-shell-8046 at
  c13164902b, which carries #9814 squash-merged and push-8046 (native notifications). BoardHttp.kt and BoardLogic.kt
  kept this branch's copies (the shell's were byte-identical to the old base d3b4c5c41e). MainActivity.kt kept this
  branch's file with the shell's push wiring ported into it: the PushTap state, onNewIntent and onSaveInstanceState
  with their keys, the PushTap data class (loadsOver, forBoard), BoardApp(pushTap) with signedOutThrough and the
  LaunchedEffect calling FirebasePush.start, and BoardHost(pushTap), whose first page is the tap's page when there is
  one. The notification ask is not built here; the shell's comment that it belongs on the Agents screen
  (PushLogic.offersAsk) is kept.
- How a tap reaches a WebView the list covers: on the Agents tab a tapped notification's page opens as a board page
  over the tab, exactly as a tapped row's chat does (`Agents.pushTapped` gives the same state as `openChat`: board
  page over the tabs, not the hand-back, loader on, earlier failure cleared, effect LoadBoard). The loop does not read
  under it, so the list cannot come back over it, and Close returns to the list. On another tab the WebView is in
  view already, so the page loads in place. An app opened by a tap does the same for its first page
  (`Agents.pushOpened`). Chosen over switching tab because it matches how a chat opens and keeps the person on the
  tab they were on. Guarded by `AgentsTabTest.aTappedNotificationIsShownOverTheListLikeAChat` and
  `AgentsTabTest.anAppOpenedOnATappedNotificationShowsItsPage`.
- Device check: a notification tapped with the app open on the Agents list, and one tapped with the app closed, each
  show the tapped page with a Close row.

