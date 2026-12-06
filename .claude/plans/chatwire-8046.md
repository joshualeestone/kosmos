# kosmos#8046: a tapped agent opens the native chat

Part of #8046. Branch `chatwire-8046`, from origin/chat-8046 (#10089, 1fe66e363d) with origin/notifyask-10105 (#10129,
1b7880709c) merged in, since both are still open into agents-8046. When they merge, this branch merges agents-8046.

## Finished looks like

- Tapping an agent on the Agents list opens ChatHost (the native chat), not the board's web chat. Back, Close, or the
  Mac's session ending (the hand-back, to the agent's web chat) leave it; the list reads again once it is closed.
- An account change (a native sign-in) drops every kept chat and draft (ChatPollers.clear, ChatDrafts.clear).
- Unit tests for the new TabState steps; Gradle exit 0 with the expected count.
- Not checkable yet: a tap on a real list opening the chat on a device needs a signed-in Mac, and emulator sign-ins
  with the review account are stopped until a separate test account exists (Liu Kang m8113). The fixtures draw each
  screen alone, so they cannot exercise the tap; that check waits for the test account.

## Verified

- Commit after the wiring (base 33def5a150): `./gradlew --no-daemon :app:testDebugUnitTest :app:assembleDebug` through
  tools/queued-heavy.sh, exit 0; test XML 396 tests, 0 failures, 0 errors, 0 skipped (396 = `@Test` in app/src/test
  then; an earlier run, the current count is below).
- Later, the keyboard follow (shared with chat-8046): built through its every-frame follow, Gradle exit 0, test XML
  406 tests, 0 failures, 0 errors, 0 skipped, Android 15 readings unchanged (nothing while open, nothing after Home
  and back). NOT BUILT from the next commit on: the capsule decided by a strict end test, the follow aimed at a row
  arriving in the same frame, an unpaired let-go ignored, and this round's openChat closing any chat. They are built
  and the Android 15 shot retaken after the 0.8.49 cut (Liu Kang m8251), before the PR.
- At the iteration 19 code (the Android 14 resize included): Gradle exit 0 through the heavy queue, test XML 399
  tests, 0 failures, 0 errors, 0 skipped; Android 15 readings redone: nothing while open, pan before, nothing after
  Back onto the list, resize once the board stand-in shows, nothing after Home and back, the keyboard down after the
  chat closes. Android 14: pan before the fix, resize after. Assumption, not measured on the real WebView: the posted
  restore lands before the visibility change is resolved (the fixture's stand-in turns visible in the same composition
  the chat leaves, and read resize).
- After the iteration 11 fixes (the commit that adds this line): Gradle exit 0, 399 tests, 0 failures, 0 errors, 0
  skipped (399 = `@Test` in app/src/test); on the emulator the keyboard shots before and after, the shipped layout,
  and the window manager's readings in android/evidence/chatwire-8046/.

## Decisions

- Where the open chat lives: `TabState.chat`, an `OpenChat(mac, session)` or null, stepped by `Agents.rowTapped` /
  `chatOpened` / `chatClosed` / `chatHandedBack` and drawn when `chatShown` says so, so the existing rules (`polls`,
  `listShown`, `closeBoard`, `afterRead`) see it and stay tested in one place. Rejected: a separate `remember` in
  AgentsHost, which the list's reads could not see. `Agents.openChat` stays as the web-chat path (the hand-back, and a
  row whose session is not an agent's, which opens the board home as before, so no row is a dead tap).
- The keyboard: while the chat is drawn on Android 15 and later, the window does nothing for the keyboard
  (`ChatScreen.KeyboardLeftToTheChat`), so the chat's own imePadding alone lifts the box. Measured on the emulator
  through ChatFixtureActivity: inside BoardHost's layout (a Column with a weighted Box) Android also slid the window,
  the keyboard was counted twice and the header left the screen; taking one piece away at a time showed the weighted
  Box is what triggers it, not the tab bar or the Scaffold's insets. The change is posted (set from the composition it
  never reached the window manager) and the window's own mode is posted back on leaving, through the attributes
  (setSoftInputMode drops unspecified). MainActivity's mode is unspecified, which Android resolves again on each view
  visibility change: measured in the fixture, with a scroll container that shows when the chat closes (as the board
  WebView does), the window read resize after close; with no visibility change it stays on nothing until the next one.
  In the app that is the Agents list, which has no text box, until the WebView next shows. Rejected: a fixed pan or a
  copy of Android's rule run at close (the WebView is hidden then, so it would pin pan), and an explicit mode in the
  manifest (changes the board's keyboard for everyone, unmeasured: the board needs a sign-in). The app cannot read the
  mode Android resolved (attributes and the decor view's params both read 0). Weakest part of this piece: the board's
  own keyboard after a chat is not measured on MainActivity's window, which needs a sign-in. The hold's bookkeeping
  (KeyboardHold: a close and an open in one frame in either order, an unspecified original, only the adjust bits
  changed) is unit-tested, shared with chat-8046; its use of the window rests on the device readings. While a chat
  holds it, the hold is set again each time the app comes back to the front (ON_RESUME): Android may decide the mode
  afresh from the window's first one when its views are shown again (reasoned from its source by review 15; measured
  on Android 15: still nothing after Home and back). The keyboard is down after Back closes the chat with it open
  (measured: mInputShown=false). Only the adjust part of the mode is changed, so a restore never shows or hides the
  keyboard. The original mode is kept per window by the first chat to hold it and put back when the last lets go, so a
  close and an open in one frame cannot leave the app on nothing. The keyboard fix does not depend on the tab bar:
  measured with it and without it. Below Android 15 the app is not drawn edge to edge, so imePadding reads nothing:
  the hold sets resize there (Android 14 panned the header off, measured; see the Android 14 bullet). Weakest part:
  Android 13 and earlier, the same call, not measured. MainActivity's hunks: the account-change clear and
  `consumeWindowInsets` on the Scaffold content (the same line is on rooms-8046, m8209).
- The tab bar is hidden while the native chat shows (`Agents.tabBarShown`), as on the iPhone, where an open chat has
  no tab bar on a phone (TwoPanes.swift, #7847). So no tab change happens under a chat, and Back (ChatHost's handler,
  the only one while it shows) or its back arrow returns to the list and the tabs. MainActivity's bottomBar returns
  early for it, so rooms-8046's tab-press lambda keeps its indentation (m8209).
- The Agents list keeps its scroll place under the chat: AgentsHost holds the list state outside the branch that draws
  one or the other, keyed on the list's Mac (another Mac's list starts at its top). It now also keeps its place across
  a board page or a tab change, where it used to return to the top. The place is the scroll offset: the first read
  after the chat may re-sort the list (a new run re-sorts unless the feed was read in the last 5 seconds), so the rows
  under it can change. Accepted: the re-sort is the list's own rule for a new run, as when the app comes back to the
  front.
- A tapped notification's board page closes an open or kept native chat, whatever tab the tap is made on, so neither
  Close nor a later press of Agents lands on another agent's conversation (the iPhone starts the tapped agent's chat
  afresh, kosmos#7418).
- The chat's running state is the row's rule (`Agents.runningForChat`): a restarting agent is not called not running,
  and a session gone from the list counts as not running, so a failed send does not offer a retry to an agent that is
  gone.
- The hand-back: ChatHost's `onOpenBoard` (signed out, or Open on the board) opens the agent's web chat as a board
  page, as a tap did before, so the board's own sign-in takes over. It is a page the person is in, so unlike the
  list's own hand-back the loop does not read under it or take it down; Close returns to the list, which reads again.

## Known gaps (accepted here)

- The chat's not-running state is the row's at the moment of the tap: the list does not read under the chat, so an
  agent that starts while its chat is open still shows as not running until the chat is reopened. The iPhone reads it
  live from its client. The same stale value decides whether a failed send offers a retry. Rejected for this step:
  reading the list under the chat, which review 7 stopped on purpose (two pollers on one Mac). What would change it:
  the thread read carrying the agent's running state.
- A rotation, or any other configuration change (dark mode, text size, language, split screen), closes the chat: the
  Agents tab's state is not saved across a recreation (the board page reloads too), which predates this branch. The
  draft survives (kept per process). What would change it: saving TabState, which is a change to the whole tab, not to
  the chat.
- The account-change clear runs on a native sign-in only. A web sign-in (the native screen's web step) or signing in
  again on a Mac's gate page after the hand-back keeps chats and drafts; they are keyed by Mac host, so another
  account sees them only on the same Mac, where signing in already gives the board's own chats with that agent. In
  practice the native-sign-in clear has nothing to clear today: nothing in a running app returns to the native sign-in
  (there is no sign-out), and a fresh start begins with both maps empty; it is there for when a sign-out lands. What
  would change it: a native sign-out path, or the board telling the app the account changed. In the other direction, a
  native sign-in after a session expired clears the same account's unsent drafts too: the app cannot tell the accounts
  apart there, and dropping a draft is the safe side.
- Open on the board, on the chat's failure screen, closes the native chat (Agents.chatHandedBack), so closing the web
  page lands on the list; the iPhone keeps the chat under it.

- Android 14 and earlier: measured on 14 (the read-only moto-g-play-2024 emulator, cleared by Liu Kang m8226, m8233).
  The window there is not edge to edge and Android panned it, sliding the chat header off; the hold sets resize below
  15, which keeps the header (evidence README). Liu Kang asked for the same resize on chat-8046 (#10089), where the
  full-screen chat has it too. Not measured: 13 and earlier (the same call). Weakest part: on 14 the hand-back restore
  order is not measured either.

- The AgentsHost wiring (a row tap opening ChatHost, Back to the list, the hand-back, the loop pausing) has no test of
  its own: the pure TabState steps are tested, and the tap on a real list needs a signed-in Mac (m8113). A Compose UI
  test would need a new test dependency (no compose ui-test in app/build.gradle), so it is left for its own change;
  the PR marks the first "Finished looks like" item as not checked on a device.
- The board settling on another Mac while a chat is open (a redirect in the hidden WebView) closes the chat
  (pageSettled starts the tab over); the draft is kept.
- Base: stacked on 33def5a150 (chat-8046 with notifyask-10105 merged). Once both land in agents-8046, this branch is
  rebased onto agents-8046 and revalidated before its PR opens.

## Raiden's NITs

- #10089 (comment 7439965756): the chat's Mac must be one of the person's Macs. Met by construction rather than by
  `requireNotNull` in makeChatPoller: `Agents.OpenChat.mac` is only ever `TabState.listMac`, which is set only from a
  `macOrigin` result (`Agents.target`), never a URL read from the WebView. Rejected: the check inside makeChatPoller,
  which has no coordinator host to check against (ChatPollers is a process object with no Context).
- #10129 (m8182): below API 33 a phone with notifications switched off never gets the ask. Not here: it changes the
  ask's behaviour on old Android (the button would go straight to the settings), so it gets its own small PR once
  #10129 lands, rather than riding in the chat wiring.

## Taken from Kano's #10089 review (2026-12-06, PR comment 7457360283), not yet done
- Nit 1 (Liu Kang m8397: in this branch, after code 6 ships): KeyboardLeftToTheChat uses SDK_INT >= 35 as a stand-in for "drawn edge to edge". Add a JVM test that fails if a theme or the manifest opts out of edge to edge (or edge to edge is turned on below 15), placed in this PR because MainActivity lives here. Written as EdgeToEdgeGuardTest (an opt-out in res or the manifest, an enableEdgeToEdge or setDecorFitsSystemWindows call in code, or targetSdk below 35 fails it); not yet built.
- Nit 2: done. Retaken at 6dd473926b on 2026-12-06 11:06 (adjust=resize), committed d3d4032dca, merged into the shell with #10089 (f3c711bf0b).
- 2026-12-06 12:51, after merging origin/android-shell-8046 (32306129b1 to f3c711bf0b, code 6) into this branch (987b641e71) and adding EdgeToEdgeGuardTest: Gradle testDebugUnitTest + assembleDebug through the queue at 2ca01a9faa, 549 tests, 0 failures (EdgeToEdgeGuardTest 3 of 3).
