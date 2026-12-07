# kosmos#8046: an open native chat survives a rotation; the sign-in clear is looked at again

Branch `chatkeep-8046`, from origin/android-shell-8046 at 43a1dda01d (#10249 merged), rebased onto b2d8f9897f
(#10267 merged, one Mac request builder), then onto 8814d92986 (#10295 merged). PR into android-shell-8046.
Taken from Raiden's two NITs on #10249 (m8432), agreed with Liu Kang (m8465).

## Finished looks like

- Rotating the phone (or any recreation, process death included) with a native chat open brings the same chat back
  once that Mac's list is up, instead of the list. Closing the chat, a board page, or a tapped notification still
  close it for good; a chat saved for another Mac is never shown on this one. Limit: the chat comes back only when
  the board's launch page settles on the chat's Mac; a recreation that lands the board on another Mac closes it, as
  before. Someone signed in through the web route has no saved session, so gets no chat back (a rotation already
  puts the native sign-in screen back up for them).
- Pure Agents steps for it, unit-tested; Gradle exit 0 through the heavy queue with the expected count; a device
  reading of a rotation with the chat open, if a fixture can show it without a sign-in.
- The sign-in clear (NIT 1) has a written decision.

## Decisions

### NIT 1, every sign-in clears drafts, even the same account after its session expired: no code change

Measured in the code at 43a1dda01d: `NativeSignInScreen.onSignedIn` runs only when `BoardApp` has no saved session
(`KeystoreSessionStore.load()` null): a first launch, a saved session that cannot be read, or after the web route. No
code in the app clears the saved session. A session that expires is found by the chat (`ChatPoller.signedOut`), which
hands back to the agent's web chat, where the board's own web sign-in takes over; that never calls `onSignedIn`. So
the same account signing in again after an expiry does not reach the clear, and drafts are kept there today.

- Rejected: comparing the account before clearing. The token is opaque to the app and `onSignedIn` gets only it, so
  this needs a new account read for a path not reached today.
- Weakest part: a saved session that fails to load in a process that still holds drafts (the Keystore key lost
  while the app is alive) reaches the clear, and drops drafts even for the same account. Rare, and losing a draft
  there is the safe side.
- Noted, not built: the reverse. A web sign-in to ANOTHER account (after a hand-back) does not clear chats or
  drafts. Drafts are keyed by Mac and session, so they would show only for the same Mac reached from the other
  account. The same holds for a chat put back after a recreation (NIT 2): the gate is the saved session the activity
  started with, which a web sign-in does not change, so a chat open before it comes back only on the same Mac.
- What would change my mind: a native sign-out, or an expiry path that clears the saved session and goes through the
  native sign-in. Then the clear should compare accounts.

### NIT 2, rotation closes the chat: built

The open chat is `TabState.chat` in `AgentsPoller`, made in a plain `remember` in MainActivity's BoardHost, so a
recreation starts a new poller with no chat. AgentsHost now keeps the open chat in `rememberSaveable` and hands it to
the new poller (`Agents.chatRestored`). `chatShown` already draws a chat only when its Mac's list is up, and `polls`
and `afterRead` look at `chatShown`, not `chat`, so the list still reads until then. `pageSettled` now keeps a chat
for the Mac it settles on (a new board Mac still drops it).

Found in the challenge loop and built:

- A chat is not put back across a sign-in. The saved state outlives a process death, and when the saved session
  cannot be loaded then, the sign-in screen comes first and BoardHost (with its saved chat) composes only after the
  sign-in, perhaps as another account. So BoardApp lets AgentsHost restore only when the activity started with a
  saved session (`restoreChat = savedToken != null`); otherwise the saved chat is read and replaced, not used.
- `chatRestored` puts nothing back for another Mac than the one the board or the list is already on (the app
  restores before either is known, but the step should not depend on that).
- A read that finds the Mac's session ended before its list came up drops a chat put back, so a sign-in on the board
  page opens the list, not the old chat (the shown-list path already closes the chat on an ended session).
- The saved value is the poller's chat, read when the chat changes, so the first save after a restore keeps the
  restored chat instead of writing null for one frame.
- Kept on purpose: a chat put back but not yet drawn (its Mac not answering) stays saved across further recreations,
  and shows when that Mac's list comes up, unless the board settles on another Mac, the session is found ended, or a
  board page or a notification tap closes it first.
- Kept on purpose: the first read after a recreation has listed nothing yet, so it gets no 401 grace; one 401, or
  no cookie, drops the chat put back (pinned in AgentsTabTest). The person lands on the list with the draft kept.

- Rejected: `configChanges` on MainActivity. It would keep everything across a rotation, but changes how the whole
  app takes a configuration change (the WebView, the text size, dark mode), far more than this NIT.
- Weakest part: after a recreation the board, then the list, shows for a moment before the chat comes back; the
  wiring between the saved value and the poller has no Compose test (the poller half is in AgentsPollerTest). A
  board launch page that settles on another Mac than the chat's closes it (see Finished looks like).

## Verified

- Gradle `testDebugUnitTest` + `assembleDebug` through the heavy queue at b5704fca3c (clean tree): 564 tests, 0
  failures, 0 errors, 0 skipped (564 = the `@Test` count). Commits after it: this section, the screenshots, and the
  challenge proof.
- Read-only API 35 emulator (moto-g-play-2024-api35, port 5590) at b5704fca3c, `AgentsHostFixtureActivity`: the list
  shows dana; a tap opens the chat; rotated to landscape the activity is recreated (logged `restored=true`) and the
  chat is still open; rotated back, still open. Controls: Back closes it to the list, and a rotation then keeps the
  list (no chat comes back). No crash. Screenshots in `android/evidence/chatkeep-8046/`.
- Challenge loop: 5 blind rounds alternating opus and sonnet, converged on round 5 (NITs only).
- Rebased onto origin/android-shell-8046 at 8814d92986 (#10295, room bubbles: rooms files only, none of this
  branch's); `git range-diff` shows all nine commits unchanged. Again at the rebased 03423cbf0e (clean tree): Gradle
  582 tests, 0 failures, 0 errors, 0 skipped (582 = the `@Test` count with #10295's tests), and the same emulator
  reading (chat open after the rotation and back; Back then a rotation keeps the list; FATAL=0).
