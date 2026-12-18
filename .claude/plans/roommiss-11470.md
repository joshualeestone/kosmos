# roommiss-11470: the iPhone draws a held post's miss under the post

## Done when
In the iPhone room, a person's own post that did not reach some agents within a day shows one line directly under it:
"This did not reach <names> within a day. Post it again if it still matters." The names are the ones people see (the
same mapping as `unanswered`). Nothing is drawn under the input box any more, and no code of the old watch is left.

## Decisions
- The line matches the board's pjWaitingTag word for word, and names are joined like pjJoinNames ("Eli, Gus and Dana").
- Under the person's own post only (`mine`); with nobody missed, roomMissedLine returns nil and nothing is drawn.
- Removed: roomHeldSay/Step/Next, HeldSay, heldSay, heldLine, keepSearchLine, answerBody (the under-the-box watch, which
  Splinter's 12-18 07:52 ruling retired with the held follow-up), and roomReceipt, which lost its last caller.
- Built on Pete's #11472 (kosmos#10858), which stopped the held sentence at the server; rebased onto main after it merged.
- Weakest premise: that `row.missed` only ever holds agents that truly missed (the server's word). If it ever carried a
  held-but-placed agent, the line would say a post failed when it did not.
