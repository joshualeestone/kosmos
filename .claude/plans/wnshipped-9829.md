# wnshipped-9829: release notes filed by the release that shipped them (kosmos#9829 item 5)

Owner: Ice Cream Kitty. Card: kosmos#9829 item 5. Not pushed before the 0.8.44 cut (it changes the promote record).

## Problem (reproduced on the card)
`kosmos whats-new` files every note under `since`, main's version the day it was written: sometimes the coming release,
sometimes the one already cut. 0.8.43's notes read as 0.8.42's, and a 0.8.43 install says it "added no notes of its own".
Rejected in review (feedback-9829 round 1): filing by shownIn (when What's New advertised it, up to 80 versions late),
and filing pending items by lastProd alone (moved between builds after each promote).

## Design
1. Stamp at the recorded promote. tools/whats-new-pool.js `build` already records the version prod serves and the commit
   it was cut from (syncWithProd, syncWithWinProd). When it records Mac prod V from commit C, it reads
   release/whats-new-pool.json AT C (git show), and every item there with no `shipped.mac` gets `shipped.mac = V`:
   exactly the items in the build people received. Windows the same into `shipped.windows`. Written once, never moved.
2. engine/releasenotes.notesFor files an item under shipped[platform] (linux reads mac) when stamped.
3. Unstamped: an item written at or after the platform's last recorded release (since >= lastProd / lastProdWin), in a
   build newer than that, is in this build, so it is filed under the build. Promote V stamps it V; an aborted V leaves it
   unstamped, so the next build files it under itself (correct: V never shipped). Older unstamped items keep since.
4. Not in this slice: a line for a version with no notes (needs the released list; next slice), and a backfill.

## Weakest premise
Two promotes before one build: build sees only the newest (V2), so items that shipped in V1 are stamped V2 (one version
late, never early). The existing note already tells the operator to record an in-between version by hand.

## Done when
Stamps written by build in a test pool with a fake prod and a real git commit; notesFor files by stamp; the 0.8.43 shape
reads as 0.8.43 before and after its promote; an aborted cut's items move to the next build; controls fail on main.
