# agentmuteios-11485: mute one agent's notifications from the iPhone (kosmos#11485, slice 2a)

Stacked on agentmute-11485 (PR #11492), which adds `PUT /api/agent-notify`, the `notify: 'muted'` field on each
`/api/status` agent row, and the server-side push gate. Merges only after #11492.

## Finished looks like

On the iPhone, an agent's chat "..." menu has a Mute notifications / Unmute notifications item. Pressing it saves on
the computer (the same setting the desktop bell sets), a muted agent shows a small bell-slash after its name in the
Agents list, and a mute set on the desktop shows on the phone at the next poll. A save that fails goes back and says so
in words where it was pressed.

## What the phone already gets for free

The phone push for a muted agent's direct messages is dropped by the server (slice 1, phonenotify.levelAllows), and the
iPhone plays no sound of its own for a new direct message (only the push). So this slice adds only the control and the
mark; it changes no notification path on the phone.

## Placement (builder's call, recorded on the card)

- The chat's "..." menu, after Star (Josh 12-11 approved that menu as the place for Star, Search and Profile,
  kosmos#10800). Words, as the menu's other items: "Mute notifications" with `bell.slash`, "Unmute notifications" with
  `bell`. While a save is out: "Saving...". No new explainer text (Josh 12-17).
- The Agents list row: a bell-slash after the name for a muted agent, the desktop's mark (slice 1, Splinter's review).
  Accessibility: the row reads "Notifications muted".
- Not on the Agent page (Profile and AI settings): the desktop has it on the chat header, and the phone's chat header is
  the "..." menu.

## Build

1. `Board.Agent.muted`, parsed from the row's `notify == "muted"` (absent or anything else is not muted, so an older
   Mac reads as today).
2. `Board.muteWriteRequest(mac:name:muted:)` PUT /api/agent-notify `{ name, notify }`; `Board.muteFailure(muted:status:
   data:)` words a refusal by the board's own answer (400 "too many muted agents", 500 "we could not save that setting",
   404 or 405 "update Kosmos on that computer" for an older one, anything else try again).
   Not built here: the bell-slash on the Today tab's agent rows (they keep muted: false) and a muted word in the chat
   title's VoiceOver value; this slice covers the Agents list and the chat menu, and both are small follow-ups.
3. `BoardClient`: `isMuted(session)` reads a held level for 8 s after a press (the desktop's AGENT_MUTE_HOLD_MS, so a
   late poll does not flip it back), else the row. `toggleMute(session)`: one save at a time per agent, shown at once,
   put back and worded on failure. `muteNote` / `muteNoteAgent` as stars have.
4. ChatView menu item; AgentsView mark.
5. Logic tests (ios/LogicTests): parse, request shape, failure words, the hold.

## Verify

iOS is built and tested on the hosted Macs only (no simulator or Xcode on the fleet Mac): push and run ios-oldest.yml
plus the regular iOS workflow; read the logs for the logic tests actually running.

## Weakest premise

That the iPhone has no local sound for a direct message. Checked by grep for dmUnread uses in ios/Kosmos (only the count
and the samples); if a foreground banner path exists that I missed, a muted agent could still show a banner while the
app is open.
