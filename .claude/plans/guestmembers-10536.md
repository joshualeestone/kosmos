# guestmembers-10536: a guest's Members card names the owner, and its empty line speaks of their own agents

Card: joshualeestone/kosmos#10536 (Mona Lisa). Found on the outside-guest walk, 2026-12-08.

## Problem

A person who joined someone else's project from outside (federation guest) opens the project and the Members
card says "No agents on this project yet." with nothing above it. The project has an owner and the owner's
agents; the guest simply cannot see them (the owner's roster is not shared to a guest). The line reads as if the
room is empty, and nothing on the card says whose project it is.

## Change (web/index.html only, plus tests and a shot screen)

1. `fedIsGuestOf(body)`: true for the members answer a guest receives (`owner === false`, not ended, a real
   `owner_name` that is not the placeholder "your other computer").
2. `fedSharedByHtml(body)`: a "Shared by" heading and one row, `<owner_name>.kosmosplus.com`, "Owner · invited
   you". The non-owner branch of `fedOutsideHtml` prepends it.
3. `pjNoAgentsLine(p)`: for a guest the empty line becomes "None of your agents are on it yet."; everyone else
   keeps "No agents on this project yet." Used by the three places that write that line: `paintSettingsMembers`,
   `paintOneProject`, and the rail's empty-members line (guarded with typeof, since the rail can paint before the
   helper's script region in an isolation lift).
4. `server.test.js` lifts `pjNoAgentsLine` into the `paintSettingsMembers` prelude (a control proved the lift
   failed without it).
5. `docs/browser-checks/mobile-shots.js` gains `fed-guest-members` for design review.

## Decisions

- Name the owner by their Kosmos+ address, never a display name: the guest's members answer carries only
  `owner_name`, and inventing a name would be a claim the data does not support.
- Rejected: showing the owner's agents to the guest (a privacy change to federation, not a copy change).
- Weakest premise: that `owner_name` is always the owner's address label for a guest. The placeholder
  "your other computer" is excluded explicitly.

## Tests

`web.guestmembers-10536.test.js` (6 tests, real helpers lifted); goes red when the owner row is removed.
Design shots: ~/work/design-shots/kosmos-10536/.

## Phone

The iPhone project info (`ios/Kosmos/ProjectInfoView.swift`) is a follow-up, not in this branch.
