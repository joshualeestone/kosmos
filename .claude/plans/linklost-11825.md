# linklost-11825: the agent check does not read a lost link as alive and asking

## Reading

#11828 (kosmos#11825 item 2) let `kosmos agent check` report an agent whose own question is standing as "alive and
asking" when its window is a running agent (`answercheck.seenIn` over the board's roster). Its round 8 review left one
warning open: a card whose link to Kosmos is lost (`linkLost`, engine/status.js linkLostFor, #5333) still counts as
seen. On such a card every whoami, reply, msg, post and report the agent runs is refused, and the card offers Restart.

## The call

`seenIn` also requires `linkLost !== true`, next to its NOT_ALIVE_STATES, which already leaves out `connection_lost`.
Such an agent then reads as a missing answer, which is what the person needs to see: it cannot answer.

## Rejected

- A new state word for "link lost": the roster already carries the field, and the check's words need no new row.
- Leaving it: "alive and asking" tells the asker to wait for a question that the agent cannot follow up through Kosmos.

## Weakest premise

- An agent with a lost link can still be typed into and could answer on its screen; the check reads its turns through
  Kosmos, which refuses them, so a missing answer is what the check can honestly say.

## Tests

- server.agent-check-9496.test.js "seenIn sees only a session in the roster read as a running agent": a control that
  the roster's card carries `linkLost: false`, and a `needs_you` card with `linkLost: true` is not seen.
