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
2. The first stamp (reviews 3 and 4). Stamping starts with a release that already carries older notes, which shipped
   earlier. At a platform's FIRST stamp, its floor (pool.stampsFloor[platform], the release before it) is recorded, and
   every carried note written before the floor is marked shipped[platform] = "before-stamps" (files under since).
   After that the floor decides nothing: every carried note with no stamp is that release's, whatever its since (a note
   merged after a cut can carry any since; a moving floor, and then any floor, dropped such notes).
3. Not stamped (review 2): a note already shown on that platform in an earlier release (shown is the Mac's record,
   except a Windows-only item); it shipped no later than that.
4. engine/releasenotes.notesFor files an item under shipped[platform] (linux reads mac) when stamped, under since when
   marked "before-stamps". Unstamped and not yet shown on this platform: once the platform has stamps, the build (its
   promote stamps it; an aborted cut's notes move to the next build); before any stamp, the build only when written at
   or after the last recorded release. Otherwise since.
5. By hand: `stamp <V> --platform --ref [--after, only before the first stamp]` and `shown --promoted --from-history` stamp with the same rule; every
   message that sends a person to record a release by hand says how to stamp it.
6. Not in this slice: a line for a version with no notes (needs the released list; next slice), and a backfill.

## Weakest premises
- Two promotes before one build: build sees only the newest (V2), so notes that shipped in V1 are stamped V2 (one
  release late, never early). The note says so and says to correct "shipped" by hand.
- The first stamp: a notes-only item written in the floor release and shipped in it is stamped with the next one
  (late). Nothing in the pool can tell it from one written then and shipped later.
- The first stamp, the other direction (review 5): a carried note with a since older than the floor is marked
  "before-stamps" and files under since, even when it first shipped in this release (a held item released now, or a
  note merged late with an old since). Windows' first stamp can come many releases after the Mac's. The note names
  every title it marked, so a person can correct one by hand.
- Matching is by title: a note renamed or removed between its cut and its promote is not stamped; the note names it.
- `stamp` needs a full sha whose package.json names the version, and, while prod still serves that version, the
  commit prod's manifest names (review 6: a build is cut from main some commits past its bump, and main keeps reading V
  until the next bump, so git alone cannot tell a build from a later main commit). Once prod has moved on, a later
  main commit still reading V would pass; the note names every title it stamped. It trusts `--after` (only before a
  platform's first stamp). Review 7: the same check guards `shown --promoted --from-history` (which records the
  promote but stamps nothing when it fails), and an unreadable prod refuses instead of skipping the check.
- A note shown in an earlier release is stamped with the release that showed it (review 7): a release only shows what
  it carries, so this is never early; since alone could be, when a release in between was recorded without a stamp.
- The note names every stamped title, and every marked one never shown; marked notes already shown are only counted.
- A first stamp whose build commit cannot be read stamps nothing and leaves no floor; if nobody runs the printed
  command, the next release's stamp takes the floor from it, and that release's own notes written in it are stamped
  one release late (review 6). Late, never early. Measured on today's pool: the first real stamp (0.8.43 over 0.8.42,
  commit c9f6bbdf43) stamps 8 notes and marks 303 older; none of the 11 written as 0.8.42 was in the 0.8.42 build.

## Done when
Stamps written by build in a test pool with a fake prod and a real git commit; notesFor files by stamp; the 0.8.43 shape
reads as 0.8.43 before and after its promote; an aborted cut's items move to the next build; controls fail on main.
