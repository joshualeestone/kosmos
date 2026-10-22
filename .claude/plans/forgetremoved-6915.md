# forgetremoved-6915: forget a removed agent that nothing is left to restore (kosmos#6915)

## The question
The promote's agent-spawn gate (#6906) leaves two throwaway agents in the board's removed list per run, each with a
Restore that cannot work (their job and folder are deleted). There was no route to forget a removed-list entry.

## Change
- `engine/remove.js` `forgetGone(name)`: refuses a name it cannot act on or an unreadable list; `not_removed` when
  the name is not in the list; `restorable` when the agent's start job (`jobFor`) or its worker folder
  (`existsExactly(create.workerDir)`) is still here; otherwise the existing `forget` drops the record.
- `server.js` `DELETE /api/removed/<name>`: 200 forgotten, 404 not in the list, 409 still restorable, 500 otherwise.
  Board-token gated as every non-listed route is (not on the agent-token list).

## Decided
- Refuse while a Restore could still work. The record is what hides the agent; forgetting it with the job or folder
  still here would put the agent back on the board, which a person forgetting a removal does not want. Such a removal
  is undone with Restore or kept. Would change my mind: a product call that "forget" should also delete what is left.
- The gate (tools/staging-agent-online-check.sh) is not changed here: on main it creates agents and does not remove
  them; the remove-then-tidy version is #6906's, still open. #6906's tidy step calls this route; said on the card.

## Tests
- `server.forget-removed-6915.test.js`: gone -> forgotten and only it (a second call 404); worker folder left -> 409,
  still listed; start job left -> 409, still listed; unknown name -> 404, nothing changed. The board runs DRY_RUN,
  so a command runner is set (forget() writes only with one). Mutation: the restorable check removed -> 2 red.
- Existing removal tests: 48/48 (root-level) and 142/142 (engine and server) pass.
