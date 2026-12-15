# tbstore-11140: one store for the throwaway board and its agents (kosmos#11140)

## Problem
tools/lib/throwaway-board.sh boots the board with AGENT_WORKFORCE_DATA=$WORK/data (store root $WORK/data/Kosmos). An
agent made on that board writes its sender token under its own HOME ($WORK/awhome/Library/Application Support/Kosmos),
where the board never reads, so /api/board-proof answers 404 and every agent-token CLI verb is refused. Measured in
the #11037 walk on 0.8.61 (comment 7720582867).

## Change
tb_boot links "$WORK/awhome/Library/Application Support/Kosmos" to "$D/Kosmos" before the board starts, once (a second
tb_boot, as after a board restart, keeps the link). This matches a real install, where both are one
~/Library/Application Support/Kosmos. Nothing in the product changes.

## Decisions
- Option 1 of the card (the link in the harness), not option 3 (carry AGENT_WORKFORCE_DATA into the agent launch): the
  bug is only in the sandbox, and option 3 changes the product's launch environment for one test helper.
- If something other than our link is already at that path, tb_boot refuses (die) rather than replacing it: a real
  folder there means an agent already wrote outside the board's store, which is the state this exists to prevent.

## Test
tools.throwaway-board-store-11140.test.js sources the helper with a stub node (the board never comes up; die is
defined not to exit) and asserts: the link exists and resolves to $D/Kosmos; a second tb_boot keeps it; a real
folder already there is refused. Control: the same harness against the helper at origin/main has no link.

## Weakest premise
The writer is assumed to resolve its store from the agent HOME (AGENT_WORKFORCE_HOME = $WORK/awhome). Measured once
(the token landed there and the walk passed with the link), not traced to the writing process.

## Done when
The walk's own workaround line can be deleted and an agent-token verb works on a throwaway board.
