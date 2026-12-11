# kosmos#8046: the web sign-in route survives a rotation; the chat's agent stays current

Branch `signinkeep-8046`, from origin/android-shell-8046 at 1531ab50f7 (#10290 and #10303 merged). PR into
android-shell-8046. Agreed with Liu Kang (m8502, m8503).

## Finished looks like

- (1) The web sign-in route, if it is reachable, survives a rotation, and a chat is still never brought back on it:
  `restoreChat` stays false on the web route, rotation included. The rule is pinned by a unit test (NativeSignInTest)
  (Liu Kang m8503, Raiden's condition on #10290). Found during the loop: the route is not reachable today (below), so
  this is defensive.
- (2) An agent's running state is current while its native chat is open, as on the iPhone. Today the Agents list
  stops reading under the chat, so the chat's "not sent" line can say an agent runs when it has stopped, until Close.
- Pure steps unit-tested; Gradle exit 0 through the heavy queue with the expected count. No emulator reading: (1)
  cannot be reached on a device (below), and (2) changes only what a failed send's line says, which needs a real Mac.
- The ChatView audit (what the native chat still lacks against the iPhone's) is written down as the next follow-up.

## Decisions

### (2) Measured on the iPhone first

`ChatView.running` is `client.isRunning(agent)` (ChatView.swift:289), which reads `client.agents`
(BoardClient.swift:1609). BoardClient's read loop stops when the app goes to the background (AgentsView.swift:219),
or through `client.hide(agentsViewer)` when AgentsView disappears with no other viewer (AgentsView.swift:205); the
chat is drawn inside AgentsView (ListAndOpen), so AgentsView does not disappear under it and the list reads on. Following it: the existing Agents
read loop goes on under the native chat (`Agents.polls` no longer stops for `chatShown`), and `afterRead` applies a
list read there as anywhere. No new request: the loop's own status read is the one the iPhone uses, so no
`Board.macRequest` caller is added (Liu Kang's condition applies only to a new read).

- An ended session under the chat changes nothing on screen: the chat's own reads (ChatPoller) find the same ended
  session and hand back to the agent's web chat. Measured: `Chat.readThread` maps a 401 or a gate page to SignedOut
  at once (board/ChatLogic.kt:261, ChatLogicTest:170-171), and ChatPoller marks signedOut on it (ChatPollerTest); a failed
  read (no answer) does not stop the chat's reads, and with no answer the list's reads cannot see an ended session
  either. A second hand-back from the list, to the Mac's home, would race it.
  Rejected: closing the chat from the list read, as the iPhone's chatEpoch does on sign-out; Android's chat already
  has its own hand-back, which is where the person should land.
- Pictures load under the chat too (the loop starts them for the list's Mac). The iPhone does the same.
- Weakest part: a read every 5 s under the chat that the old design avoided, alongside the chat's own reads; it is
  the iPhone's cost too. The chat hands back on its first ended read (ChatPoller, no grace); the list's 15 s grace
  under the chat changes only its own record, nothing on screen. An ended read under the chat marks the run as having
  listed nothing since, so if the person presses Close before the chat's own hand-back, the next 401 hands back to the
  board at once (tested); until then, for at most one read, the rows shown are from before the end.
- What would change my mind: a measured cost on a slow connection (two read loops on one Mac).

### (1) The web route kept across a rotation

Measured during the loop, after Raiden's NIT and the plan had both assumed otherwise: `NativeSignInScreen` takes
`onWeb` but never calls it (`@Suppress("UNUSED_PARAMETER")`, since 2237ee456a, which built the screens with no web
page step, Josh 12-02). So `skipNative` is never set and nobody reaches the web route today; the rotation bug Raiden
described cannot happen now. Kept anyway, as defensive: the change is small, the rule it pins is the one that must
hold if a web step comes back, and dropping it leaves the latent bug for whoever wires `onWeb` again. Rejected:
dropping (1) from this PR. What would change my mind: Liu Kang preferring no dormant code; then (1) comes out and the
NIT is closed as not reachable.

`skipNative` becomes `rememberSaveable`. The rule moves into a pure step, `NativeSignIn.appScreen(token, webRoute,
savedAtStart)`, so a test pins it: the web route shows the board with `restoreChat = false`, after a rotation too.

- Raiden suggested a separate saveable "started at a sign-in screen" flag if skipNative became saveable. Not needed,
  and it would be wrong: `savedAtStart` is read from the Keystore by each new activity, and the web route never saves
  a session, so it is false for every web-route activity. A saved "started at sign-in" flag would also stay true
  after a native sign-in and a rotation, refusing a restore that is right (the saved session is then this account's).
- Weakest part: nothing reachable exercises (1), so no device reading can show it; only the pure rule is tested.

## Follow-up (not this PR)

- The native chat against the iPhone's ChatView: an audit of what is still missing (Liu Kang m8503: the next piece).
  It reads ChatView.swift, ChatChoices.swift and ChatFiles.swift against ChatScreen, ChatHost, ChatLogic and
  ChatPoller, and lists each iPhone behaviour as ported, deliberately not ported (with the reason), or missing, so
  the next slices can be cut from the missing list.

## Verified

- Gradle `testDebugUnitTest` + `assembleDebug` through the heavy queue at 84fb7565f2 (clean tree, on
  android-shell-8046 at 1531ab50f7): 604 tests, 0 failures, 0 errors, 0 skipped (604 = the `@Test` count). Commits
  after it: this section and the challenge proof.
- No device reading (Liu Kang m8505): (1) cannot be reached on a device, and (2) needs a live Mac, which the test
  account has none of.
- Challenge loop: 5 blind rounds alternating opus and sonnet, converged on round 5 (NITs only).
