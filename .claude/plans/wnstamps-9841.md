# wnstamps-9841: three leftovers from #9840 (release notes stamps)

Stacked on wnshipped-9829 (#9840).

## Items
1. A note a release showed but nobody stamped (build commit unreadable, or recorded with --from) filed under since after
   the floor, which can be older than any release that carried it. Fix in engine/releasenotes.js filedUnder: once the
   platform has a stampsFloor, a shown unstamped note with shownIn newer than the floor files under shownIn (clamped to
   the build). A release only shows what it carries, so never early. shownIn is the LATEST release it can have
   shipped in (a window holds 5 of the notes a release carries): a hand stamp of an earlier release that carried it
   moves it earlier, never later (review 5); a later readable stamp writes the same value (#9840 review 7). Chosen over a provisional stamp at record time: no new pool
   field and no write path.
2. A manifest naming a short app.commit printed a `stamp --ref` the full-sha check refused. `stamp` (and the history
   path) now take a 7 to 40 character sha, resolve it with git rev-parse --verify, and compare the resolved sha with
   the manifest's commit. A name (a branch, HEAD) is still refused.
3. stampShipped's platform filter: the card called it redundant. Review 4 showed it is not: without it a note retagged
   away from a platform since its build is stamped and counted there. Kept, and pinned by a retag test.

## Weakest premise
Item 1 trusts shownIn to be a release that carried the note. That holds when the promote is recorded from the build's
own window (build's sync, `shown --from-history`). A promote recorded with `shown --from <file>` can name a note merged
after the cut (main keeps reading V and rebuilds its list), which then files under shownIn, early; the old code filed
it under since, which is no later, so this is not a regression (review 1). Refusing --from after the floor would close
it; left for now because --from is the documented fallback when history cannot be read.
Item 2 uses the resolved sha for the reads `stamp` and `shown --from-history` make to check and stamp (package.json,
the pool at the build): pinned by a git on PATH that records its arguments (review 2). The --from-history ref is
resolved once, before anything is read or marked (review 4), and a hex-named branch or tag is refused, since rev-parse
prefers a name to a prefix. Not resolved: the build sync's reads at the manifest's commit. An ambiguous short sha
there gives a refusal that blames fetching; a branch or tag NAMED like the manifest's commit would be read instead of
it (review 8), the hole closed for `stamp` and --from-history. Deferred to a follow-up card: prod's manifests carry 40
characters today and the repo has no hex-named refs (checked in review 5). No test builds a commit and a tree sharing a
7-character prefix (the reason it matters); the recorded arguments show the short form never reaches a <sha>:<path>.
Item 1 never files a shown note before it was written: the newer of shownIn and since (review 2), and a later stamp of
such a note writes the same value, so it does not move (review 3).

## Done when
Each item has a test that fails before its fix; the 9 related test files and the repo's pre-PR selection pass.

Review 7 premise: shownIn does not record which platform's release showed a note, so a note retagged after it was
shown can file under a release of the other platform that never carried it. Kept: the old rule (since) was earlier
still, and no note in the real pool has been retagged after it was shown. A fix would record the platform with shownIn.
