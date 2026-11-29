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
- how much of the box, squashed, is a run of ours from its start and from its end, told only from 8 characters (a
  shorter run matches anyone's text by chance; it is said as "under 8");
- after a run of 8 or more, the KIND of the first character that breaks it (a letter, a digit, a punctuation mark, a
  control character, a non-ascii letter or symbol), never the character; an emoji is never cut in half;
- whether the box was empty before our paste (yes, or unknown when it was not read: a box with text in it before the
  paste is refused and never pasted into, so "no" cannot happen there), and the agent's state as read (idle, working,
  ...), remembered (not read now), or unread.
The squashed length of the box is not said: beside the box's own length it would count its spaces, roughly its words.
A box of ours plus someone's words reads as a long run then a break; a redrawn character reads as a run broken by
punctuation or a non-ascii symbol and a long run at the end.

The card's earlier plan, `longpaste-8333.md`, is the first half (the five more looks); this file is the second.

## Rejected
- Pressing Enter on a box that is mostly ours: that is the unsafe direction (#6249 keeps a mixed box unsent) and nothing
  measured says which boxes are safe.
- Logging the box words: the line is a permanent warning in a log people send us; the existing privacy test stays.

## Tests
- deliver passes emptyBefore and the pane state: asserted on the line (control: dropping them fails it).
- The measurements: ours plus words, ours with one character redrawn (the breaking character never logged), and an
  empty box with no state.
- Mutant controls: dropping the state at the call, a floor of 1, and no surrogate step-back each turn a test red.
- engine/chat*.test.js: counts are given with the commit they ran on, in the commit messages.

## Weakest premise
That the next event will be on this board, with this build, soon enough to matter. The card stays open after this
merges; the next line closes the question.
