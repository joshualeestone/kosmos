# dupstamp-9859: never stamp a note whose title another note shares, or a held one

Card: kosmos#9859. Stacked on wnstamps-9841 (PR #9844), which changes the same function; retargeted to main when #9844 merges.

## Correction found in review 1

The card's first case cannot reach the real paths: `readPool` already refuses a title twice in today's pool ("appears twice", #5711), so `markShown` never marks two notes with one title. What remains real: a title reused by a new note after a rename (only one note has it now), a title held twice in the pool at the build's commit, a held note, and a note written after the release. `stampShipped` is also called with pools built in memory.

## The call

`stampShipped` matches the build's notes by title. Titles are not unique, so:
- a note is stamped only when its title is one note's alone on this platform, in the pool now and at the build's commit, and it is the same note as far as the pool can show: the same `since` and the same `line`. A line-only change looks the same as a split, so it is left for a hand stamp (late, never early) and named. Review 3 replayed the pool's history since 2026-10-01 and found reworded lines rare (a few per release at most) and no changed since. A note shown on this platform in a release older than this one is exempt from the same-note check (reviews 4 and 5): it is stamped from its own shown record (shownIn, or since when later), never with this release, and the release that showed it carried it. Shown in this release or later, it takes the check like any other. On the first stamp of a platform, an old note reworded since is named apart, with `before-stamps` as the value to set;
- a carried note now held is not stamped, and is named;
- only a note `notesFor` itself could have carried is stamped: shown or pending (never held), with a `since` not newer than the release.

Rejected: keeping the first note of a title in pool order and leaving the later ones. That depends on the pool's order, which is a convention only (#9858's round 8 found that). Rejected: matching by since alone (review 2): a note split after the cut can copy its since.

Duplicates are counted among this platform's notes only, because a Mac-only and a Windows-only note may share a title.

## Weakest premise

That duplicate titles stay rare. There are none in origin/main's pool today (354 items). If they become common, every one of them waits for a hand stamp, which is late but never early. A per-note id in the pool would end the guessing.
