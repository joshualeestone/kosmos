# bubbleread-8046: TalkBack reads who wrote each message (#8046 audit, Partial)

Side branch into android-shell-8046. Rebases last after the 0.8.52 cut (Liu m8880: #10392, #10396, then Sub-Zero's parts).

## Done when
1. TalkBack on a kept message says who wrote it ("You" or the agent's name), the time when the row has one, then the words (Markdown marks not read), in the shape of the iPhone's ChatView `spoken(who:at:text:)`. Deliberate difference: the iPhone reads Markdown marks
   aloud (Board.messageSpoken passes text with no table through), Android reads the text as drawn.
   A table is also read as drawn (pipes), since Android draws no tables yet (audit item 10); reading by rows goes with
   that slice.
2. The bubble's TalkBack actions (Copy text; Reply and reactions from parts 2 and 3) and each link's entry in TalkBack's
   Links menu are still there. Copy text and the link were heard on the device; Reply and the reactions, added by the
   rebase onto 818e29cd41, are checked from the code (one semantics node carries the label and all of CopyMenu's actions).
3. The time line under the bubble is not read a second time.

## Decisions
- **A label on the bubble's own text node, not a merge.** The iPhone makes the whole row one element; here the bubble's
  text node carries CopyMenu's customActions and Compose's per-link entries, and the reply line (#10388) and reaction pills
  (part 3) are their own stops by design. Merging or clearing would drop those (Sub-Zero m8881). Rejected: mergeDescendants
  on the row; a 1 dp speaking leaf before the bubble (two stops per message).
- Reactions, link previews and failed state are not folded into the label: pills and the failed line are their own stops
  today. Folding Reactions in can follow part 3.
- Pending bubbles have no label yet (outside this change), so a message in flight is read without "You" until the
  Mac keeps it. Follow-up: give PendingBubble the same label once this lands.
- A message with files (the FilesBubble branch of MessageRow, slice E1) is not labelled here: its words bubble, its
  cards and its time line stay as the base reads them. The who and when there need a home that also serves a
  file-only message, which has no words bubble to carry them (the cards are their own stops). Rejected: the label on
  the words bubble only, which would say who and when for some file messages and not others. Follow-up, with
  PendingBubble's. Would change my mind: a design for file rows that puts who and when on the first card.

## Weakest part
That TalkBack still offers each link once the Text node has a contentDescription. Narrowed from Compose 1.7.3's
bytecode: TextLinkScope draws each link as a child Box with combinedClickable, and a parent contentDescription removes
no children (only clearAndSetSemantics or a merge would).
Heard on 2026-12-07 (TalkBack 15, API 35 AVD, evidence in android/evidence/bubbleread-8046, with a control build without
this change): the bubble is read "Dana, 3:14 AM: The sources are at https..." once, the time line is no longer a stop,
Actions holds Copy text and Links holds the link. On both builds the link is reached through TalkBack's Links menu, not
as its own swipe stop (Compose 1.7's way for a link inside text); this change does not alter that.
Would change my mind: TalkBack skipping the links, in which case the label moves to a leaf before the bubble.
The device read checks, on a bubble with a link: the links are offered, Copy text is offered, the label is spoken once.
Known cost of a label: TalkBack's word-by-word reading walks the label ("Dana, 8:05 AM: ...") rather than the bare text,
as on the iPhone, whose bubble is one labelled element.
The label is plain text, so a link's words in it carry no "link" cue; the link itself is offered in TalkBack's Links menu.
