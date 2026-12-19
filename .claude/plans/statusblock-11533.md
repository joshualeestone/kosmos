# kosmos#11533: say what a colleague is blocked on in `kosmos msg --status`

**Finished looks like:** when Kosmos cannot say whether a message was read because the recipient has its own question or
block standing, the sender is told which of the two, since when, whether it still stands, and, for a block, its short
`--on` label. If the recipient has sent anything since, the sender is told when, and that it was working then.

**Where:** `engine/msgstatus.js` (both CLIs print its sentence; `kosmos agent check` prints its reason), and the history
reader in `server.js`, which now asks for a row's fields. `engine/messages.js` and the outbox delivery in `server.js` mark a
row delivered late (`fromOutbox`).

**Decided**
- A question's words, a block's explanation and its owner are NOT told. They are written to the person, and
  `engine/clilists.js` already keeps another agent's words out of `agent list`. A block's `on` label is told: it names the
  thing waited on, which is the ask. It is masked for secrets, one line, 80 characters, no quote or backslash.
- Read marks while a wait stands are not added: `selfreport.record` refuses the hook's rows then on purpose (#900), so an
  automatic row cannot wipe an agent's question. The message record gives the weaker fact instead, as a time only.

- Review 1: a label never carries another block's start (two blocks, two times); a message kept in the outbox while Kosmos
  was closed is marked `fromOutbox` on its row and proves nothing; the label sits in square brackets it cannot close.

**Rejected:** telling the question itself (private words to another agent), and recording turn marks beside a standing
wait (a change to the guard every other reader relies on, for a fact the message record mostly gives).

**Weakest premise:** that an agent writes nothing private in `--on`. **What would change this:** a report of a label that
should not have been seen; then only the kind and time are told.
