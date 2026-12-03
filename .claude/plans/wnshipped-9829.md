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
   release/whats-new-pool.json AT C (git show) and runs notesFor on it: exactly the notes that build carried (review 1:
   not held ones, not other platforms'). Each with no `shipped.mac` gets `shipped.mac = V`. Windows the same into
   `shipped.windows`. Written once, never moved.
2. The floor (review 3). Stamping starts with a release that already carries older notes, which shipped earlier. So
   only notes written at or after the platform's floor are stamped: pool.stampsFloor[platform], set ONCE, at the first
   stamp, to the release before it. A floor that moved with each release dropped a note merged after a cut with an
   older since (since is typed by hand), which is the card's own symptom.
3. Not stamped (review 2): a note already shown on that platform in an earlier release (shown is the Mac's record,
   except a Windows-only item); it shipped no later than that.
4. engine/releasenotes.notesFor files an item under shipped[platform] (linux reads mac) when stamped. Unstamped, not
   yet shown on this platform, and written at or after the floor (or, before any stamp, the last recorded release): the
   build, since its promote stamps it, and an aborted cut's notes move to the next build. Otherwise since.
5. By hand: `stamp <V> --platform --ref [--after]` and `shown --promoted --from-history` stamp with the same rule; every
   message that sends a person to record a release by hand says how to stamp it.
6. Not in this slice: a line for a version with no notes (needs the released list; next slice), and a backfill.

## Weakest premises
- Two promotes before one build: build sees only the newest (V2), so notes that shipped in V1 are stamped V2 (one
  release late, never early). The note says so and says to correct "shipped" by hand.
- The first stamp: a notes-only item written in the floor release and shipped in it is stamped with the next one
  (late). Nothing in the pool can tell it from one written then and shipped later.

## Done when
Stamps written by build in a test pool with a fake prod and a real git commit; notesFor files by stamp; the 0.8.43 shape
reads as 0.8.43 before and after its promote; an aborted cut's items move to the next build; controls fail on main.
