# pendread-8046: TalkBack reads who wrote a message still on its way (#8046 audit, bubble read follow-up)

Side branch into android-shell-8046, off 92c49856f6 (#10443, the bubble read). The follow-up that plan named:
"give PendingBubble the same label once this lands" (Liu m9033: build it now, local until called).

## Done when
1. A message the person sent that the Mac has not yet brought back as a row (SentRow) is read by TalkBack as the
   kept row will be: "You: words" while it is sending, failed, not confirmed or kept undelivered, and
   "You, 4:02 AM: words" once it shows as sent (Kept or Taken), as the iPhone's PendingBubble spokenLabel
   (`at: item.shownAsSent ? item.at : nil`).
2. Once it shows as sent, its drawn time line is not read a second time.
3. Its existing actions (the long press's Copy and Delete, Try again on a failed one) and its other lines (the failed
   line, the Mac's reason, Send as a new message, "Not confirmed", the undelivered note) are unchanged.

## Decisions
- **The same label, on the same node as a kept row's** (`Chat.bubbleSpoken`, through Bubble's actions modifier). The
  bubble sits inside SentRow's combinedClickable Box, which merges it, so the Box's one TalkBack element carries the
  label and keeps the Box's click and long-click labels. Rejected: a label on the Box itself (the same result, but a
  second place where a bubble's label is set).
- **No time until it shows as sent**, as the iPhone: a message on its way has no time the Mac agrees with yet, and the
  Sending state already hides its time line from TalkBack.
- The failed line, the reason and "Not confirmed" stay their own stops, not folded into the label as the iPhone folds
  them: a kept row's failed line is its own stop too (#10443), so the two read alike.
- The reply line over a pending answer stays its own stop, as on a kept row.
- Messages with files are not here: they wait for replyfiles-8046 and filemenu-8046 (Liu m9033). A label on the words
  bubble only stays rejected (some file messages would say who and when, some not).

## Weakest part
That the merged Box reads the label once and not the label and then the words. The kept row's label sits on the Text
node itself and was heard once (android/evidence/bubbleread-8046); here the Text is merged into a clickable Box, where
Compose carries both the content description and the text up to the one node, and TalkBack speaks the content
description when there is one. Heard on 2026-12-08 (TalkBack 15, API 35 AVD, android/evidence/pendread-8046): the
sent reply is read "You, 9:18 AM: Yes, the printer has it." once, its time line is not a stop, and the failed one is
read "You: About that old quote. Button" (no time, still a button). RESOLVED.
Would change my mind: TalkBack reading both, in which case the label moves to the Box with the Text's own semantics
cleared.
