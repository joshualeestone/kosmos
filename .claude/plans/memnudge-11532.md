# memnudge-11532: tell the person when an agent is nearly full (kosmos#11532, slice 1)

## What already exists (measured on origin/main 9f871e7366 before building)

- The board card's memory ring changes colour by band and carries a number badge when nearly full (NEARLY_FULL = 80).
- The agent's page: the Memory box says "Memory nearly full. <name> will soon summarise its older context..." and sits
  beside Fresh start, whose Restart opens the dialog with "Write a handoff, then restart" (#3492).
- Auto-save (#1724, on by default, 85%) types a handoff prompt into the agent. It tells the person nothing: its only
  record is a board log line (kosmos#8021).

So the card's gap is not a missing reading or a missing control: it is that nothing reaches the person (or a
coordinator) unless they open that agent's page.

## The call

On auto-save's first handoff prompt of a climb, whatever its delivery said, Kosmos posts one note, in its own voice
(messages.roomNote), in every project room the agent is on:

> Dana's memory is 86% full. To start it fresh without losing its place, open Dana's AI Settings in Kosmos on your
> computer, press Restart under Fresh start, then choose "Write a handoff, then restart".

Words from Mona Lisa's design review (Fleet Builders m16851): "Kosmos on your computer" covers the board and the
desktop app, the words match #11535's direct-conversation line, and "without losing its place" says why. The iPhone
gets the handoff choice in #11536, so the words stay true when it ships.

"In Kosmos on your computer", not just "in Kosmos": until #11536, the iPhone app's restart dialog has no handoff
choice, so its Restart would lose the context the note is about (recorded on kosmos#11535).

The page opens on its direct conversation; Fresh start is in AI Settings (as chat.js's "Restart under its AI Settings"
says). The note claims no "soon": auto-save can start at 75%, where the page itself still says "Room to spare".

Whatever its delivery: an agent whose box is busy or holds the person's text can climb to the wall with every prompt
held, and that is when the person most needs to know. So the note says nothing about the prompt (not "Kosmos asked
it"), and "Write a handoff, then restart" asks for a new handoff, so it does not promise reuse of auto-save's.

- engine/autohandoff-sweep.js: sweepOnce takes a `told` map (like postAsked) and marks each prompt entry `tell` on the
  climb's first prompt only; the map is cleared with the band when fill drops under the threshold.
  `nearFullNote(name, fill)` is the note's text.
- engine/projects.js: `idsFor(session)`, a pure read like `namesFor` (projectsFor's describe can write), skipping
  archived projects (as describe's activeMembershipCount does). Paused projects still get the note.
- server.js: `autohandoffTellRooms` posts the note; `autohandoffTick` (seams `tell` and `told` after `send`; `told`
  defaults to a module-level map, so the timer's pinned call is unchanged) calls it for each prompt marked `tell`, with
  the card's display name (no name when the card has none: the note then says "An agent") and the FRESH fill. It follows the prompt's own
  rule: only a fresh reading at or over the threshold. No note, and the climb stays untold (so a later prompt of the
  same climb can tell), when the fresh read failed, the agent is not in it, its fill is unreadable or under the
  threshold, or no room took the note (no project yet, or every write failed).
- A room note is read in the room (the room view, `kosmos room`); it is not typed into any agent's session, so it wakes
  nobody, the full agent included.

## Rejected

- A restart button inside the Memory box: Fresh start's Restart is beside it on the same screen, and the code records
  the design call that a restart on a memory reading is "a control looking for an occasion". It would duplicate, not add.
- Adding near-full to Needs attention or a phone push: Needs attention means someone is waiting on the person (the
  board's own comment ranks "someone is waiting on you" above "memory is nearly full"); a push for every agent crossing
  85% on a long day is noise. A room note is read where the person and the coordinator already read.
- A note on every band (85/90/95/100): once per climb; a drop below the threshold starts a new climb.

## Weakest premise

That the person reads project rooms. An agent on no project gets no note (a direct-conversation notice from Kosmos does
not exist yet; that is the follow-up). And a note only goes out while auto-save is on: with it off, nothing tells the
person except the ring.

## Accepted

- The band record (`autohandoffBands`) lives in the board process. After a board restart an agent still over the
  threshold is a first again: it is prompted again (as before this change) and its rooms get a second note. Persisting
  the bands would change the prompt's own behaviour too, which this card does not ask for.
- An unreadable fill (null) ends no climb, for the told map as for the bands: clearing on null would re-tell an agent
  whose reading blinks out mid-climb. A restarted session reads low once it is readable, and that low reading ends the
  climb.
- An agent that leaves the board while its climb is told keeps its mark in that board process (as its band does), so a
  new agent given the same session name while still over the threshold is not told. Clearing marks for agents missing
  from a reading would re-tell every agent caught mid-restart, which is far more common.
- How often the board-restart repeat fires: once per board restart, in each room, for each agent still over the
  threshold (an update day with several restarts repeats it each time). Same as the handoff prompt itself.
- Turning auto-save off mid-climb freezes the told mark with the bands (no sweep runs while it is off), so a climb
  that starts again before auto-save is turned back on is not told. Needs a settings toggle mid-climb; same as bands.

## Not changed

No web/ or ios/ file: the note renders through the existing room view. Copy goes to Mona Lisa for review on the PR.
