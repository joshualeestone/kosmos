# roomedges-10063: three edges of the iPhone room that the Android port closed (kosmos#10063)

## Why
Found while the rooms screen was ported to Android (#8046). Each was reasoned from `ios/Kosmos/BoardRoom.swift`, not seen on
a device. Each is reproduced here as a failing logic test on main before its fix.

## Finished looks like
- A newest page with no row this build draws leaves the room as it is shown (it used to clear it at every read).
- A Kosmos line from a computer that sends no `key` keeps one identity when the newest page slides (it used to show twice).
- A yes to a post that says nothing of delivery reads as unsure, so the room is searched for the post (it used to say
  "Not posted" and put the words back in the box).

## The calls
- `refreshRoom`: the replace-on-gap rule needs `page.rows` not empty. Otherwise the merge runs, which keeps what is shown
  and its older cursor.
- `parseRoom`: the keyless fallback id is the line's time, kind and words (text, from, doing, because). Two lines alike in
  all of that on one page get `|#1`, `|#2` in their order among themselves, so a page never holds one id twice.
- `roomPostResult`: a 2xx with no `delivery.state` and no `error` is `.unsure`. A 2xx that carries an `error` is still
  that refusal, as before.

## Rejected
- Hashing the fallback id: nothing gained, and the id is harder to read in a failing test.
- Dropping a second like line on a page: two real lines would become one.

## Weakest premise
Two like keyless lines at the same instant on either side of a page boundary (one last on an older page, one first on
the newest) get the same id, and reading earlier messages keeps one row for the two. On main they stayed two. Left: a
fix needs state across pages, for a computer old enough to send no keys and two identical lines in one second.

Also, two like keyless lines at the same instant, when the newest page slides so that only one of them is still on it: the one
left is read as the first, so the second's row is kept beside it as a stale copy until the room is reopened. It needs a
computer old enough to send no keys and two identical lines in one second.

## Tests
`ios/LogicTests/room/main.swift`, section "kosmos#10063", and three lines beside the post-answer checks. On main's
`BoardRoom.swift` three of them fail (the empty page, the sliding page: 6 rows where 4 are right, the bare yes).

## Not shown
Nothing was looked at on a device or a simulator: these are pure functions and no screen changes.

## Review record
#### Iteration 1
Nothing above MINOR. [MINOR] twins across a page boundary become one row: named above and in the code, left. [MINOR] a
comment said the double-post invitation was gone; the words are still back in the box until a read settles it: reworded.
[NIT] two new checks could not fail on main: one now compares single-row pages, with both ids unwrapped. [NIT] the
order count took in posts: counted only for rows that use the fallback, with a test.
