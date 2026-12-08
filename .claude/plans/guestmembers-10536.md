# guestmembers-10536: a guest's empty Members line speaks of their own agents

Card: joshualeestone/kosmos#10536 (Mona Lisa). Found on the outside-guest walk, 2026-12-08.

## Problem

A person who joined someone else's project from another account opens it and the Members card says "No agents on
this project yet." The owner's agents are on the project; the guest simply is not shown them. The line reads as if
the room is empty.

## Change (web/index.html, plus tests and a shot screen)

1. `pjNoAgentsLine(p)`: "None of your agents are on this project yet." when `p.shared` is set, else "No agents on this
   project yet.". server.js sets `shared` on a project only for a member link (role 'member'), never for this
   account's own other computer (role 'self'), so no text match and no wait for the async members answer.
2. The three places that write the empty line call it: `paintSettingsMembers`, `paintOneProject`, and the rail's
   empty-members line (typeof-guarded for isolation lifts). `server.test.js` lifts it into the
   `paintSettingsMembers` prelude.
3. `docs/browser-checks/mobile-shots.js` gains `fed-guest-members`, which edits the projects answer in its own
   context.

## Decisions

- The owner is already named in the project's header ("Shared by <owner>.kosmosplus.com.", pjPaintShared). A first
  version also added a "Shared by" row to the Members card; review iteration 1 found it repeated the header and
  could disagree with it, so it was dropped.
- Rejected: showing the owner's agents to the guest (a privacy change to federation, not a copy change).
- Unchanged on purpose: the rail's other empty case, "This project's agents are not on this board right now.", for a
  project whose agents exist but are not on this board. That is true for a guest too, so it keeps its line.
- Weakest premise: that a guest's project always arrives with `shared` set. If a future link role also means
  "joined from another account", it needs adding to server.js's member check, and the server.js pin in the test
  will point there.

## Tests

`web.guestmembers-10536.test.js` (4 tests): the line for a guest, controls for own project, own-computer share and
no project, a pin on server.js's member-only `shared`, and that all three painters call the helper. A mutation
(keying on sharedRoom) turns 2 red. Design shots: ~/work/design-shots/kosmos-10536/.

## Phone

The iPhone project info (`ios/Kosmos/ProjectInfoView.swift`) still writes the old line; its model does not decode
`shared`. Card #10542 (claimed by Mona Lisa). #10536 does not close until the phone is covered or #10542 is on it.
