# groupcorrects-10591 (kosmos#10591 slice 2b): `kosmos msg --corrects <id> <words>`

Stacked on groupstatus-10591 (slice 2a, PR #10599), itself on groupmsg-10591 (slice 1, PR #10597). The card stays
open (Addresses): slice 3 (the Windows CLI, help text, agent instructions) is still to come.

## Finished looks like
An agent that sent `kosmos msg leo,raph "the release is at 3pm"` (m40) runs `kosmos msg --corrects m40 "the release is
at 4pm"`. Each of leo and raph gets a direct message whose envelope reads `corrects m40`, under a new group id the
sender can `--status`. The same works for a message to one agent. A correction is neither refused nor counted by the
hourly per-pair limit; one message can be corrected at most 3 times. Only the sender can correct a message. Tests
pin the engine, the route and the Mac CLI, each behaviour with a control.

## Calls made
- The words follow the id; no agent is named. The board finds the recipients from the message, so a correction cannot
  be aimed at anyone the original did not reach, and the CLI cannot get the set wrong.
- A group's correction goes to the group row's names, resolved now (slice 1's iteration 2 call): a name that was no
  agent then is refused again in its own line. A message to one agent, or one copy of a group, is corrected for that
  one agent.
- A correction of a correction goes to the same agents as the correction it cites, and its envelope cites the first
  message, whose corrections the cap counts, so chaining cannot step past the cap.
- Not counted and not refused by the hourly limit, as the card asks (the reports' spend was corrections sent again).
  The loop valve exists for a coordinator in a loop, so the cap of 3 per message is the bound instead. The same send
  again (its send id) is that correction, not one more.
- A correction never folds into the message it corrects, even with the same words (the fold and held-queue keys carry
  `corrects`).
- Refused before anything is sent, each refusal logged as an event: a malformed id; an id that is not the sender's
  message (the same words as one that does not exist); names or --in-reply-to beside it (route and CLI); over the cap.
- A correction is never kept in the outbox (the outbox delivers to a named agent), as a group is not.

## Rejected
- Editing the delivered text in place: it is already typed into each agent's window.
- Naming the agents again on the command line: it would let a correction reach agents the original never did.
- Exempting corrections with no cap: a sender looping on corrections would then have no valve at all.

## Weakest premise
That 3 corrections per message is enough for honest use and small enough to bound a loop. A sender that needs a
fourth change is told to send a new message, which the hourly limit counts as usual.
