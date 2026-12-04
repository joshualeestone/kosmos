# dupstamp-9859: never stamp a note whose title another note shares, or a held one

Card: kosmos#9859. Stacked on wnstamps-9841 (PR #9844), which changes the same function; retargeted to main when #9844 merges.

## The call

`stampShipped` matches the build's notes by title. Titles are not unique, so:
- a note that shares its title with another of this platform's notes is not stamped by the release, and both are named in the output for a hand stamp;
- only a note `notesFor` itself could have carried is stamped: shown or pending (never held), with a `since` not newer than the release.

Rejected: keeping the first note of a title in pool order and leaving the later ones. That depends on the pool's order, which is a convention only (#9858's round 8 found that). Rejected: matching by title and line. A note's line can be reworded after a release, and then the note that really shipped would go unstamped.

Duplicates are counted among this platform's notes only, because a Mac-only and a Windows-only note may share a title.

## Weakest premise

That duplicate titles stay rare. There are none in origin/main's pool today (354 items). If they become common, every one of them waits for a hand stamp, which is late but never early. A per-note id in the pool would end the guessing.
