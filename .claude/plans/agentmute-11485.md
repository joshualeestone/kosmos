# agentmute-11485: mute one agent's notifications (kosmos#11485)

Josh, 2026-12-18 13:33 CST: "It would be cool if I could mute particular agents so I didn't get notifications from them".

## Finished means

On the board, the web page and the Mac app (this slice): a person can set one agent to Muted from that agent's chat
header, and from then on that agent's direct-message answers make no sound, no Mac banner and no phone push, while
the agent's unread count still rises. Setting it back to All restores today's behaviour. The setting lives on the
board, so every device reading the board sees one value. Pictures to Splinter for Josh before merge.

Slice 2 (separate PR): the same control on iPhone and Android. Their pushes are already silenced by slice 1, since
the board decides whether a push is sent; slice 2 adds only the control and the indicator.

## Decisions (reversible, documented here and on the card)

- **Two levels, All and Muted.** Projects have three (#7210) because a room has posts addressed to others; an agent's
  direct messages are all addressed to the person, so "Mentions only" would mean nothing.
- **What Muted silences: the agent's direct-message answers only** (the `replied` event, its sound and banner).
  Kept: its "needs you" alerts, crash-loop warnings, and anything in a project, which follows that project's own
  level as the card asks. Rejected: silencing everything from the agent. A muted agent that is stuck waiting on the
  person must still be able to say so; the card's ask is "its direct messages".
- **Storage: a new board store, engine/agentnotify.js, agent-notify.json**, shaped like engine/stars.js (a list of
  muted session names; absent means All). Rejected: a field on the agent card, which holds the agent's own data and is
  written by agent-create; the person's preference does not belong in it. Rejected: localStorage, which would not
  follow the person across devices.
- **Route: GET/PUT /api/agent-notify**, refused for agent tokens (403), as /api/agent-stars and the project `notify`
  field are: a request carrying an agent's token is refused. That stops the kosmos CLI, not a process on this
  computer that leaves its token off (the same limit as stars).
- **Joined computers:** mutes are keyed by session name on this board. An agent from a joined computer with the same
  name as a muted local agent shows the bell-slash here, though its pushes come from its own board. Left as is: names
  rarely collide, and the cost is a wrong icon, never a lost message.
- **Clients learn it from the agents list**: each row of /api/status gains `notify: 'muted'` when muted (absent = all),
  so no extra poll.
- **Push path: the same gate as #7210.** phonenotify.levelAllows gains an agent check for `replied` events, wired from
  server.js like setProjectLevel, so the cooldown, Mac-held and quiet-hours paths that already re-check levelAllows
  re-check this too.
- **Placement: a bell button in the chat header caption row, beside read-aloud (#d-conv)**, pressed state = muted,
  with no text label in the header. No explainer text (Josh 12-17: the control is the explanation); the button's
  accessible name says what it does.
- **Changed after Splinter's review (12-18):** a muted agent carries a small bell-slash after its name in the agent list,
  My Agents and on cards (mutedMark, no words, labelled for screen readers), so a person can see who is muted without
  opening each chat. This replaces the planned "Muted" text label. The page holds a just-chosen level for a few seconds
  (agentMutedNow) so a status answer written before the save cannot undo the press.
- **Backup and recovery:** agent-notify.json is on the same three lists as agent-stars.json (board backup settings,
  storecheck's described stores and its last-good copies), so a restore keeps the mutes and a damaged file can be
  put back.
- **The hold covers sound and notices too:** ringNewAgentMessages and macNoticeRises read agentMutedNow, so a late row
  cannot ring through a mute just pressed.
- **A removed agent's mute is kept, like its star:** mutes are keyed by session name and nothing forgets them, so an
  agent re-created under the same name starts muted. Deliberate, to match stars; the list is capped at 500.
- **A damaged agent-notify.json is never overwritten by a press:** it reads as nobody muted (so nothing is quieter than
  chosen) and a PUT answers 500 with "We could not save that." Overwriting it would erase whatever mutes it still holds.
  The way back is storecheck's last-good copy, which this file now has. Same rule as stars.

## Weakest premise

That `dmUnread` rising is the only page path that rings or banners for a direct message. The map found two sites
(ringNewAgentMessages and macNoticeRises/macNoticeRings); a third path would leave a muted agent still ringing. The
browser check exercises a muted agent answering and asserts no pop and no Mac notice.

## What would change it

Josh wanting a muted agent's "needs you" alerts silenced too (one line in levelAllows), or wanting the control on the
agent's page instead of the chat header.

## Verify

- Unit: engine/agentnotify.js store (default all, mute, unmute, bad input refused, cap); phonenotify levelAllows with a
  muted agent's replied (dropped), its needs (kept), a project post (project level decides).
- Server: PUT refused for an agent token; /api/status row carries notify.
- Browser check: mute an agent from its chat header; its answer raises the unread count but plays no pop and sends no
  Mac notice; unmute restores both.
