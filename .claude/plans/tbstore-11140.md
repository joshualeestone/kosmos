# tbstore-11140: one store for the throwaway board and its agents (kosmos#11140)

## Problem
tools/lib/throwaway-board.sh boots the board with AGENT_WORKFORCE_DATA=$WORK/data (store root $WORK/data/Kosmos). An
agent made on that board writes its sender token under its own HOME ($WORK/awhome/Library/Application Support/Kosmos),
where the board never reads, so /api/board-proof answers 404 and every agent-token CLI verb is refused. Measured in
the #11037 walk on 0.8.61 (comment 7720582867).

## Change
tb_boot links "$WORK/awhome/Library/Application Support/Kosmos" to "$D/Kosmos" before the board starts, once (tb_boot
run again on the same WORK keeps the link). This matches a real install, where both are one ~/Library/Application
Support/Kosmos. Nothing in the product changes.

## Decisions
- Option 1 of the card (the link in the harness), not option 3 (carry AGENT_WORKFORCE_DATA into the agent launch): the
  bug is only in the sandbox, and option 3 changes the product's launch environment for one test helper.
- If something other than our link is already at that path, tb_boot refuses (die) rather than replacing it. Neither
  caller (plus-signin-auto.sh, board-render-auto.sh) puts anything there, so this only guards a future caller that
  seeds the agent HOME before the first boot.

## Test
tools.throwaway-board-store-11140.test.js sources the helper with a stub node (the board never comes up; each tb_boot
runs in a subshell, so its die exits only that). Five tests of the link (a sixth pins the premise, below): the link
exists and resolves to $D/Kosmos; a second tb_boot keeps it; a link to the same folder spelled another way is
accepted; a real folder, or a link elsewhere, already there is refused and left as it was. Controls, run by hand (not
committed): four of the five fail against the helper at origin/main; the spelled-another-way test passes there (main
has no link check) and fails only against a text comparison of the link (readlink = $D/Kosmos), which is what it
guards.

## Weakest premise
The writer is assumed to resolve its store from the agent HOME (AGENT_WORKFORCE_HOME = $WORK/awhome). Measured once
(the token landed there and the walk passed with the link). A sixth test pins the store rule itself
(engine/store.js dataRootFor with AGENT_WORKFORCE_HOME and no AGENT_WORKFORCE_DATA is the linked path, Mac and Linux);
what it cannot see is the agent launch starting to pass AGENT_WORKFORCE_DATA, which would only make the link unused.

## Done when
The walk's own workaround line can be deleted and an agent-token verb works on a throwaway board.
