# wnstamps-9841: three leftovers from #9840 (release notes stamps)

Stacked on wnshipped-9829 (#9840).

## Items
1. A note a release showed but nobody stamped (build commit unreadable, or recorded with --from) filed under since after
   the floor, which can be older than any release that carried it. Fix in engine/releasenotes.js filedUnder: once the
   platform has a stampsFloor, a shown unstamped note with shownIn newer than the floor files under shownIn (clamped to
   the build). A release only shows what it carries, so never early; shownIn is fixed, so it does not move; the next
   readable stamp writes shownIn anyway (#9840 review 7). Chosen over a provisional stamp at record time: no new pool
   field, no write path, and it also covers notes recorded with --from.
2. A manifest naming a short app.commit printed a `stamp --ref` the full-sha check refused. `stamp` (and the history
   path) now take a 7 to 40 character sha, resolve it with git rev-parse --verify, and compare the resolved sha with
   the manifest's commit. A name (a branch, HEAD) is still refused.
3. stampShipped's platform filter was redundant (carried is per platform already): removed.

## Weakest premise
Item 1 trusts shownIn to be a release that carried the note. markShown sets it only when a promote of that release is
recorded with its own What's New, so it holds unless someone edits shownIn by hand.

## Done when
Each item has a test that fails before its fix; the 9 related test files and the repo's pre-PR selection pass.
