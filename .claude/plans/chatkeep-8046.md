# kosmos#8046: an open native chat survives a rotation; the sign-in clear is looked at again

Branch `chatkeep-8046`, from origin/android-shell-8046 at 43a1dda01d (#10249 merged). PR into android-shell-8046.
Taken from Raiden's two NITs on #10249 (m8432), agreed with Liu Kang (m8465).

## Finished looks like

- Rotating the phone (or any recreation, process death included) with a native chat open brings the same chat back
  once that Mac's list is up, instead of the list. Closing the chat, a board page, or a tapped notification still
  close it for good; a chat saved for another Mac is never shown on this one.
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
  account.
- What would change my mind: a native sign-out, or an expiry path that clears the saved session and goes through the
  native sign-in. Then the clear should compare accounts.

### NIT 2, rotation closes the chat: built

The open chat is `TabState.chat` in `AgentsPoller`, made in a plain `remember` in MainActivity's BoardHost, so a
recreation starts a new poller with no chat. AgentsHost now keeps the open chat in `rememberSaveable` and hands it to
the new poller (`Agents.chatRestored`). `chatShown` already draws a chat only when its Mac's list is up, and `polls`
and `afterRead` look at `chatShown`, not `chat`, so the list still reads until then. `pageSettled` now keeps a chat
for the Mac it settles on (a new board Mac still drops it).

- Rejected: `configChanges` on MainActivity. It would keep everything across a rotation, but changes how the whole
  app takes a configuration change (the WebView, the text size, dark mode), far more than this NIT.
- Weakest part: after a recreation the board, then the list, shows for a moment before the chat comes back; the
  wiring between the saved value and the poller has no Compose test.
