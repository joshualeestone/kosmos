# msgpaused-11295: the agent list says when an agent is paused (kosmos#11295)

## Why
`kosmos msg` refused an agent as "paused" while `kosmos agent list` showed it Idle. Measured with the real functions: a
swarm switched off (its daily token limit, Stop, or the person) is refused every message (`chat.js` typingGate reads
`card.swarm.active`), and the list prints only the card's word, which stays Idle. Neither reading is stale: both come
from the same live setting, and the list left it out. A pause by the token limit lifts by itself after midnight, which
fits the report's message that went through two hours later. That the reporter's agent was a swarm is inferred: "paused"
in a refusal by `kosmos msg` is said only for one.

## Change
`engine/clilists.js` only: the row carries `paused` (limit, stopped or person), and the list prints one line under the
agent: "paused, so messages to it are refused: ...". The card's word and the first columns stay as they are, so a script
that splits them is unchanged. Both command lines print it, since both use this file.

## Not done
- `kosmos msg` printing "Told <agent>": it already says which of the four happened (Placed with, Queued with, Held for,
  Not confirmed). "Told" would say less.
- Quiet hours and a company's usage cap also refuse messages; their sentences do not say "paused", and they are not
  one agent's state.

## Weakest part
The report gave no refusal text, so the cause is the only match in the code, not a reading of that computer.

## Done when
- The list says paused exactly when a message is refused as paused, for each of the three reasons, tested on one card.
- An active swarm, an ordinary agent and a stranger's session with the same name get no line.
