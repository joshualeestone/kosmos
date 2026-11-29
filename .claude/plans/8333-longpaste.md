# kosmos#8333: say why a box read as other (the instrument, not yet the fix)

## What the log already showed (searched 22:3x CST 11-28)
board.log has three new "[delivery] not pressed, box read as other" lines, all 11-17, all the card's shape: a box
SHORTER than the message (wire 548 / box 471, 405 / 404, 678 / 452), steady after 5 more looks. They are room posts
m4546 and m4553 (Fleet Builders). Their outcomes say who: claudebot (both) and pigeonpete (m4546), "unconfirmed".
None is over 800 characters, so none is a "[Pasted text]" fold: the card's guessed cause is not what happened there.
The masked line cannot say what did: whether the agent was busy (claudebot nearly always is), or the box drew a
character differently from what we typed, or someone's words really were there.

## The call
Make the line able to name the cause, and build no fix on a guess. notPressedLine adds, as numbers and kinds only:
- the squashed box length, how much of it is a run of ours from its start and from its end;
- the KIND of the first character that breaks the run from the start (letter, digit, punctuation, non-ascii letter,
  non-ascii symbol), never the character;
- whether the box was empty before our paste (yes, or unknown when it was not read: a box with text in it before the
  paste is refused and never pasted into, so "no" cannot happen here), and the agent's state as read (idle, working,
  ...), remembered (not read now), or unread.
A box of ours plus someone's words reads as a long run then a break; a redrawn character reads as a short run broken by
punctuation or a non-ascii symbol and a long run at the end.

## Rejected
- Pressing Enter on a box that is mostly ours: that is the unsafe direction (#6249 keeps a mixed box unsent) and nothing
  measured says which boxes are safe.
- Logging the box words: the line is a permanent warning in a log people send us; the existing privacy test stays.

## Tests
- deliver passes emptyBefore and the pane state: asserted on the line (control: dropping them fails it).
- The measurements: ours plus words, ours with one character redrawn (the breaking character never logged), and an
  empty box with no state.
- All 22 engine/chat*.test.js files: 500 pass.

## Weakest premise
That the next event will be on this board, with this build, soon enough to matter. The card stays open after this
merges; the next line closes the question.
