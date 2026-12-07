# kosmos#8046: the web sign-in route survives a rotation; the chat's agent stays current

Branch `signinkeep-8046`, from origin/android-shell-8046 at 1531ab50f7 (#10290 and #10303 merged). PR into
android-shell-8046. Agreed with Liu Kang (m8502, m8503).

## Finished looks like

- (1) A person who chose the web sign-in page stays on it across a rotation (today the native sign-in screen comes
  back), and a chat is still never brought back for them: `restoreChat` stays false on the web route, rotation
  included. The rule is pinned by a unit test (NativeSignInTest); keeping the choice across a rotation is wiring
  (skipNative saveable), read on the emulator (Liu Kang m8503, Raiden's condition on #10290).
- (2) An agent's running state is current while its native chat is open, as on the iPhone. Today the Agents list
  stops reading under the chat, so the chat's "not sent" line can say an agent runs when it has stopped, until Close.
- Pure steps unit-tested; Gradle exit 0 through the heavy queue with the expected count; an emulator reading of (1)
  after Liu Kang's "cut ended" line (port 5590, no sign-in).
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

`skipNative` becomes `rememberSaveable`. The rule moves into a pure step, `NativeSignIn.appScreen(token, webRoute,
savedAtStart)`, so a test pins it: the web route shows the board with `restoreChat = false`, after a rotation too.

- Raiden suggested a separate saveable "started at a sign-in screen" flag if skipNative became saveable. Not needed,
  and it would be wrong: `savedAtStart` is read from the Keystore by each new activity, and the web route never saves
  a session, so it is false for every web-route activity. A saved "started at sign-in" flag would also stay true
  after a native sign-in and a rotation, refusing a restore that is right (the saved session is then this account's).
- Weakest part: a web-route person who later gets a saved session some other way. No path saves one but the native
  sign-in today.

## Follow-up (not this PR)

- The native chat against the iPhone's ChatView: an audit of what is still missing (Liu Kang m8503: the next piece).
  It reads ChatView.swift, ChatChoices.swift and ChatFiles.swift against ChatScreen, ChatHost, ChatLogic and
  ChatPoller, and lists each iPhone behaviour as ported, deliberately not ported (with the reason), or missing, so
  the next slices can be cut from the missing list.
