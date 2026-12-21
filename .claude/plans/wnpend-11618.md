# wnpend-11618: What's New for 0.8.71 names the Kosmos+ team line

**Card:** #11618 (Add this team without Kosmos+ lands on Settings, Kosmos+ naming the team), built in PR #11625.

**Why now:** the pool item "Kosmos+ teams say why" was added held in the 0.8.70 notes branch (wnlines-0870), because #11625 had not merged and the window must never describe a change the build lacks. #11625 merged 2026-12-21 after the 0.8.70 merge hold lifted, so the item is set pending for 0.8.71.

**Change:**
- `release/whats-new-pool.json`: the item's status `held` to `pending`. Words (Mona Lisa's) and rank unchanged.
- `web/whats-new.json`: rebuilt with `node tools/whats-new-pool.js build 0.8.71`. The item enters the window's top list, so the cut's freshness check (#7617) needs the rebuild in this branch.

**Not changed:** the "New agent opens on ready-made teams" line carries to 0.8.71 because prod still serves 0.8.69, which never announced it; that is the build tool's rule (#5711), not this branch's choice.

**Checks:** the 19 What's New and release-notes test files (209 tests, 0 failed, 5 skipped).

**Weakest premise:** that #11625's merge is the whole of what the line describes. It is: the line says the Kosmos+ page names the team, which is the #11625 change on main.
