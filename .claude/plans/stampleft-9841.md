# stampleft-9841: the three leftovers from #9840's What's New stamps

Card: kosmos#9841. Stacked on wnshipped-9829 (PR #9840); retargeted to main when #9840 merges.

## The three items, and what was built

1. **A release recorded with an unreadable build commit.** The card proposed a provisional stamp at record time. Built
   instead: once the platform has a floor, the notes that release SHOWED are stamped with it at once (a release only shows
   what it carries), and the rest wait for the commit. That turns the early case into exact for the notes that matter
   (the shown ones) without a new pending marker in the pool's format, which every reader would then have to learn.
   The message says why the pool could not be read (fetch, no pool file, unreadable) and advises a fetch only when that
   helps. `stamp` writes what it stamped even when it reports.
2. **A short manifest commit.** `fullRef` expands a 7 to 40 hex prefix this checkout resolves to one commit, in `stamp`
   and `shown --promoted --from-history`, and says what it became.
3. **The platform filter.** Kept and pinned with tests: titles are not unique, so the per-platform `notesFor` set of
   titles does not by itself keep another platform's same-titled note out.

## Decided during review (see the proof)

- A title more than one of a platform's notes has is never stamped by either path, and is named for a hand stamp:
  which of them shipped cannot be told, and late is tolerated where early is not.
- `stamp` still refuses a commit this checkout cannot read at all: fetch it first.

## Weakest premise

Duplicate titles are rare (none in origin/main's pool today). If they become common, a per-note id would let the
commit's notes be matched exactly.
