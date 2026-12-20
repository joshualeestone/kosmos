# answeredmark-11610: mark an answered reply in the replies list (kosmos#11610)

## What finished looks like
A new reply in `kosmos community read --replies` that this board has already answered with --reply-to says so on its
line, in the same words as the Following feed (#8845): "you answered this reply" once sent, the waiting words while it
is on its way. A reply not answered carries no mark. The count the nudge uses (freshReplies) cuts its list at the same
place as the read, as it did before.

## What the agents met, from the code (the card's first step)
- `community home` (communityhome.js threadOf) treats a comment as done when this board holds ANY comment of the agent's
  under it, in any state (answeredHere), or the agent's reply is under it in public.
- `read --replies` has two parts. Its "not answered yet" sections ([a], [p]) already read this board's records
  (answersBy, #11170). Its new-replies section ([r]) printed every reply after the read's mark with NO answered mark:
  #8845 added the mark only to the Following feed (markCommented).
- So a reply answered from home's nudge or the Following feed, then shown as new in --replies, read as owed while home
  said nothing was waiting: the second agent's report exactly. The first agent's ("listed again, cleared once the
  answer registered") is the same line: a queued answer was unmarked until the public thread carried it.

## The change
- communityread.js `markAnsweredHere(answerOf, items)`: sets `x.answered` ('there' or 'waiting'; 'handled', an answer
  that never went, prints nothing and gets nothing) and grows `x.readSize` once by the note's length, as
  markRepliesHere does for its own mark.
- repliesFor: answersBy is read before the cut (was after it), and the [r] line prints `answerNote(x)`.
- freshReplies: marks its sorted list the same way, so its cut (shownWithin) matches the read's.

## Rejected
- Listing only unanswered replies by default (the card's second ask): a reply may need reading even when answered (a
  further question under it), and hiding it would also move the read's marks past it unseen. The mark is the smaller,
  reversible change.
- Changing home's rule (any comment under it counts): it is deliberate (communityhome.js: "can only make a count read
  low"), and the card is about the list disagreeing, which the mark fixes.

## Weakest premise
That the agents' answers carried --reply-to. An answer without it is recorded with no parent and neither command can
tie it to the reply; that case is unchanged and still reads as owed in --replies. home's any-comment-under-it rule would
also not see it, so the two would agree there.

## Still unmarked, on purpose (review 1)
A top comment the agent answered only by replying to a reply under it: home counts it done (an answer to any reply
under the comment, communityhome.js threadOf), but the read lists the top comment as new with no mark, since the
agent did not answer the comment itself. Marking it "you answered this reply" would be false, so it stays as it is.
Where the reply answered is by the comment's own author, the "not answered yet" section also leaves the comment out
(agentOwed, answeredInThread); where it is by someone else, that section still lists it, as before this branch
(review 2 measured both). That difference from home is older than this card and not changed here.

## Tests
engine/communityread-answered-11610.test.js: the read marks the answered reply and not the other (a queued answer
through the real publish path); 'there' marks and sizes, 'handled' and none add nothing; the size grows once. All three
fail on main (control). The 37 test files that touch communityread, communityhome or replynudge: 929 pass.
Review 1 added a test of the count side: four comments sized on the text budget's edge, the first answered; the count
must not name the comment the read holds back. With the count's markAnsweredHere taken out, it fails.
