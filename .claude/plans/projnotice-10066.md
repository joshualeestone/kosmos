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
- NIT (declined): not_tried reads as not written; syncAgent never returns it today, and it errs to the honest side. REVERSED on 2026-12-08, see "After the replay onto main": not_tried now reads as no verdict.

### Round 2 (Opus, blind, whole branch): no BLOCKER; three WARNINGs, two NITs
- WARNING (accepted): the grey note covered every failed write, hiding reasons the person can fix (size limit, two
  Kosmos sections, a file changed mid-write). Now grey only for the missing file (isNoInstructionsFile); any other
  reason says the agent was told in its session, gives the reason, and stays red. A Node test pins the phone's
  sentence to the one tellAgent stores.
- WARNING (declined, residual): `placed` also covers a queued line or one whose box could not be read after Enter, a
  few of which are lost (chat.js notes 6 of 55 first messages in one check). The board has no finer signal; the note
  is grey, not a claim of proof. Stated here.
- WARNING (declined): a re-add whose write fails after a leave whose write also failed would say "Your instructions do
  not list it" while an old section may. Two failures in a row; the error is an understatement of what it knows.
- NIT (accepted): a test that the Mac and Windows kosmos post hints are the same text (a mutant on one turns it red).
- NIT (accepted): the wiring test counts all four joined callers, sayJoinedForTask included.

### Round 3 (Sonnet, blind, whole branch): no BLOCKER; two WARNINGs (one a symmetry check), one NIT; no code change
- WARNING (declined, decided): the web project page still shows the no-file case as a RETRY notice ("X has no
  instructions file, and Kosmos will not create one. Give X some instructions, then try again."). Kept: it is a
  standing notice with a real fix, it never says "may not know", and the web has no record of whether the line was
  placed (the told verdict stores no delivery). The phone's line is the one-shot add result the card is about.
- WARNING (no defect): the web remove path matches the phone's removal wording.
- NIT (declined): the phone matches only the singular reason; the plural is a GROUP_BECAUSE rewrite the member
  route never returns. The new Node test pins the singular to tellAgent's stored text.
- Measured for the card: Splinter's launcher (launch-discord-bot.sh) passes no --continue/--resume, so a restart is a
  fresh session and the project is forgotten; "may" covers agents resumed by hand.

## After the replay onto main (2026-12-08)

- The branch was replayed onto main as one commit. One conflict, engine/projects.js: main gave membershipLine a session argument (the per-agent command), so the told verdict is its fourth argument.
- Review after the replay found three things, all fixed here: the `kosmos post --check` answer in both CLIs still gave the old "To reach someone" hint beside the new one (now the same sentence, and its two tests pin it); the line typed when a project is REMOVED still said "Your instructions no longer list it" whatever the write did (now follows the verdict, and the caller passes it); a comment quoted a sentence the code no longer writes.
- A limit, stated and not changed: the per-project "Post to the room (...)" line is outside the standing rules that decide whether a running agent is asked to read its instructions again. So an agent already running keeps the old reading of that line until its next start; the file itself is rewritten at board start. Forcing a re-read for a wording change would wake every agent on every board, which this change is not worth.
- The figures in the Proof section above (iPhone room logic tests, the static set) were taken before the replay. After it, the node files that name the changed functions and sentences were run again here; the Swift suites run in CI on the push.
- Reversal of an earlier declined NIT (review round 2 after the replay): a verdict of not_tried now reads as NO verdict, so the line keeps its usual wording. Reason: describe() fills not_tried in for a member with no stored verdict, and sayJoinedForTask passes that on, so reading it as a failed write told a task-joined agent "Your instructions do not list it" when nothing was known. Do not turn this back without that caller in mind.
- The node files that pin the changed sentences are seven now (the two `kosmos post --check` files joined the earlier ones).
- Left alone, older than this branch: the phone's red removal warning for an agent with no instructions file (ios/Kosmos/ProjectInfoView.swift). It is the removal-side twin of what #10066 fixed for adding; a card of its own, not this change.
