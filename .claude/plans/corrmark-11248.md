# iPhone rooms: an earlier post already loaded is marked when its correction arrives (kosmos#11248, iPhone half)

The rule is on the card, agreed with Kano for Android. This is how the iPhone does it.

## Finished means
1. An earlier post already loaded gets "Replaced by a later message" when its correction arrives on a newest page without it.
2. Only the same agent's later post marks it. With several corrections the newest wins.
3. When the correction has gone, the mark goes at that read, or moves to the newest correction left.

## How
- `Board.withCorrections` works the marks out from every post held, after each newest read and each earlier page of the
  live room. `RoomRow.replacedBy` is that answer, never an input except to a read the computer could not answer (ok:false takes no mark off);
  `replacedBySent` keeps the board's own word beside it.
- `Board.mergeEarlier`: the copy shown still wins over an earlier page's copy, but a mark only the page's copy has is kept.
- A mark follows its target's own mark to the end, so it never points at a post that is itself replaced (review 1).
- When the post the board named is not held, a later post of the same agent that corrects it takes the mark (found by Kano).
- The archive is not worked out: its marks stay as the board sent them.
- The views are unchanged: they already draw `replacedBy`.

## Decided
- Two fields, not one. Rejected: writing the worked-out mark over the board's, because a mark would then feed itself and
  could outlive the link it came from.
- Rejected: working it out while drawing. The room is drawn far more often than it is read.

## Known and accepted
- m3 corrects m2 and m4 corrects m1, with m1 and m2 not held: m3 gets no mark from m4 on the phone (on the card). It
  has none, or keeps one on an earlier correction, until the posts between load or the board sends it.
- An archived post on screen, corrected by a live post, gets its mark when the archive is next read, not before.
- A newest read already on its way when an earlier page lands can take off a mark for a post newer than itself. The next
  read brings that post and the mark with it.

## Weakest part
- A mark adds a line above a post. When that post is above the reader, the list has to hold the reader's place, as it does
  when reactions arrive. Not measured for this mark.
