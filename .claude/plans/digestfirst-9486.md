# digestfirst-9486 (kosmos#9486 slice 12, stacked on slice 8, heldfirst-9486)

## Measured first (06:45 CST 12-05, this Mac's 0.8.47 board, board.log [loop-held] since its 02:16:47Z start)
The room digest's snapshot (server.js minute sweep, roomhold.flushDigests) held the loop 17.0 s over the night, the
one safeRoster caller in the minute timer no slice covered.

## In this branch
- server.js: the digest block asks roomhold.anyHeld() first and takes its snapshot only when a post is held, the gate
  slice 8 put on flushReleased. A digest is made only of held posts (flushDigests and flushOnIdle both start from
  heldProjects), so with none held it tells nothing, and it writes no digest time and tidies nothing either.
- engine/roomhold.js: anyHeld's comment names both callers.

## Weakest premise
That posts are rarely held on a real board (05:12: none). While any post is held anywhere, both snapshots run as before.

## Tests
server.agyhold-4588 (+1, the gate's shape), engine/roomdigest-7246 (+1, nothing held tells nothing; one held is seen
and told). Control: removing the gate fails the shape test.
