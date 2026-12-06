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
  tools/queued-heavy.sh, exit 0; test XML 396 tests, 0 failures, 0 errors, 0 skipped (396 = `@Test` in app/src/test).

## Decisions

- Where the open chat lives: `TabState.chat`, an `OpenChat(mac, session)` or null, stepped by `Agents.rowTapped` /
  `chatOpened` / `chatClosed` / `chatHandedBack` and drawn when `chatShown` says so, so the existing rules (`polls`,
  `listShown`, `closeBoard`, `afterRead`) see it and stay tested in one place. Rejected: a separate `remember` in
  AgentsHost, which the list's reads could not see. `Agents.openChat` stays as the web-chat path (the hand-back, and a
  row whose session is not an agent's, which opens the board home as before, so no row is a dead tap).
- The tab bar is hidden while the native chat shows (`Agents.tabBarShown`), so the chat has the whole screen and the
  keyboard to itself. Measured on the emulator through ChatFixtureActivity: drawn inside the Scaffold above the tab bar,
  the window slid the chat's header off screen with the keyboard open, whether or not the Scaffold's padding was
  consumed, and whether the window's keyboard mode read resize (16, set by an experiment since removed) or the default
  (0); drawn full screen, the header stays and the box sits on the keyboard, in both modes. Rejected: keeping the tabs and finding why, which is open-ended with no device to try fixes on. Weakest
  part: the cause inside the tabs is not understood, only avoided. What would change it: a device study that finds it,
  or a ruling that the chat must keep the tabs (the iPhone keeps them). MainActivity's hunks: the account-change clear
  (m8197, m8199), this bottom-bar condition, and `consumeWindowInsets` on the Scaffold content (kept: correct for any
  screen inside that pads for bars itself). Sent to Scorpion before the PR.
- Not added: setting the window's keyboard mode to resize while the chat shows. Tried and measured with a control: full
  screen, the shot with the default mode is the same as with resize, so it changed nothing and was taken out; ChatScreen
  is as #10089 left it.
- A board page over the tab (a tapped notification) hides the chat; closing that page shows the chat again.
- The hand-back: ChatHost's `onOpenBoard` (signed out, or Open on the board) opens the agent's web chat as a board
  page, as a tap did before, so the board's own sign-in takes over. It is a page the person is in, so unlike the list's
  own hand-back the loop does not read under it or take it down; Close returns to the list, which reads again.
- `agentRunning` comes from the list's row for that session (`Agent.running`), so the chat shows the same not-running
  state the row does.

## Known gaps (accepted here)

- The chat's not-running state is the row's at the moment of the tap: the list does not read under the chat, so an
  agent that starts while its chat is open still shows as not running until the chat is reopened. The iPhone reads it
  live from its client. Rejected for this step: reading the list under the chat, which review 7 stopped on purpose
  (two pollers on one Mac). What would change it: the thread read carrying the agent's running state.
- A rotation closes the chat: the Agents tab's state is not saved across a recreation (the board page reloads too),
  which predates this branch. The draft survives (kept per process). What would change it: saving TabState, which is a
  change to the whole tab, not to the chat.
- The account-change clear runs on a native sign-in only. A web sign-in (the native screen's web step) or signing in
  again on a Mac's gate page after the hand-back keeps chats and drafts; they are keyed by Mac host, so another account
  sees them only on the same Mac. What would change it: a native sign-out path, or the board telling the app the account
  changed.
- Open on the board, on the chat's failure screen, closes the native chat (Agents.chatHandedBack), so closing the web
  page lands on the list; the iPhone keeps the chat under it.

## Raiden's NITs

- #10089 (comment 7439965756): the chat's Mac must be one of the person's Macs. Met by construction rather than by
  `requireNotNull` in makeChatPoller: `Agents.OpenChat.mac` is only ever `TabState.listMac`, which is set only from a
  `macOrigin` result (`Agents.target`), never a URL read from the WebView. Rejected: the check inside makeChatPoller,
  which has no coordinator host to check against (ChatPollers is a process object with no Context).
- #10129 (m8182): below API 33 a phone with notifications switched off never gets the ask. Not here: it changes the
  ask's behaviour on old Android (the button would go straight to the settings), so it gets its own small PR once
  #10129 lands, rather than riding in the chat wiring.
- After the iteration 3 fixes (8b14079460): Gradle exit 0, 396 tests, 0 failures, 0 errors, 0 skipped; keyboard shots
  in android/evidence/chatwire-8046/.
- The keyboard control after iteration 4: the same fixture built without the resize setting, window mode logged 0,
  full screen identical to the resize build; inside the tabs the same slide as before.
