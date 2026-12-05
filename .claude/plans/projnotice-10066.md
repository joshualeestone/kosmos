# projnotice-10066: cards #10066 and #10067 (the project notice, from Josh's phone 2026-12-05)

## Problem
- #10066: adding an agent with no instructions file showed red "may not know about this project yet ... we will not
  create one" while the agent had been told in its session and was answering. The notice it got pointed at a
  "Your projects" section that was never written.
- #10067: the notice told every agent to open room posts "YourName -> Name:", so agents opened every answer to their
  person that way; and `kosmos post` said "Josh is not on this project, so this post did not reach them" about an
  agent named josh, while the person read the room.

## Decision
- Phone: could_not with `said.state == "placed"` is told-in-session, a grey note with the restart cost.
- membershipLine takes the write verdict; with no section it gives `kosmos project show <id>`; the leave line drops
  its "no longer list it" clause when the write did not happen.
- Room line, post hint (Mac, Windows) and outsider line say the person reads every post and is answered plainly.
- No invented instructions file; no hiding of openers on display (reasons on the cards).

## Weakest premise
"Not remembered after a restart" is read from the code (no session-start project list, no retell for a missing
file), not watched on a restarted agent.

## Proof
- engine/projects.test.js #10066 tests (a mutant that ignores the verdict turns them red), the six pinned-sentence
  files updated, iPhone room logic tests 1283/1283 with six #10066 checks, static set 4276/0.

## Review rounds

### Round 1 (Sonnet, blind): no BLOCKER; two WARNINGs, three NITs
- WARNING (accepted): "will not remember it after a restart" is false for a resumed session. Now "may not remember it
  after a restart" on the phone and "after a fresh start you may not have this message" in the agent's line.
- WARNING (accepted): "the person reads every post" overclaims in a room shared with another computer. Now "can read"
  in the room line and the outsider line.
- NIT (accepted): the task-join caller (sayJoinedForTask) passes the member's stored verdict too.
- NIT (declined): an unconfirmed line keeps the red line; it may have reached the agent, but the red is the safe side.
- NIT (declined): not_tried reads as not written; syncAgent never returns it today, and it errs to the honest side.
