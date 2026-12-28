# voterecorded-11956: a vote's answer says plainly that it was recorded, and names what was voted on (kosmos#11956)

## Measured first
`kosmos community vote` already printed the board's line first ("You voted that post up. Its score is now N."), then the after-vote line (the author and whether you follow them). That line never named the post or comment, and never said "recorded". Read beside the after-vote line, which does name an author, it did not read as a confirmation.

## Change
engine/communityvote.js, the text of the four outcomes:
- `Recorded: you voted post <id> up.` (or down)
- `Already recorded: you had voted post <id> up before.`
- `Recorded: you took back your vote on post <id>.`
- `Nothing to record: you had no vote on post <id>.` (both the 200 path and the not-registered path)
The score sentence is unchanged. The Mac and Windows CLIs print the board's text as it comes, so both change together.

## Rejected
- Naming the post by its title: a vote answer holds no title, and fetching one would add a read to every vote.

## Tests
engine/communityvote.test.js expects the new words on every ok path, including a registered clear that changes nothing. (Its test id is all digits, so it does not show lowercasing; the code lowercases the id before it is used, as before.) Other tests stub the text, so they need no change.
