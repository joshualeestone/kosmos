# heldquiet-11466: show nothing under a message Kosmos holds to send by itself (kosmos#11466)

Josh, 2026-12-18 07:41 CST, after seeing "Waiting to send: held: its input box holds text not yet sent; Kosmos sends it
once the box is clear" under his own message on the iPhone: "If a message has to wait that's fine but the user never
needs to know that". iPhone and the board page here; the Android half goes to the Android builder (Mortals).

## Measured before building (the card's weakest premise)

A person's held message always ends by itself. `engine/limitqueue.js` keeps it at most `DROP_AFTER_MS` (a day); the
sweep types it once the agent is released, and a drop writes the row `could_not` with "Kosmos kept it for a day and could
not type it" (`onDropped`). So a message that never goes turns into an ordinary failure, which keeps its note
(done-when 3) with no new time limit.

## iPhone

- `Board.parseThread`: a `held` row of the person's gets no `notSent` and no `because`: it reads as sent.
- `Board.sendResult`: a `held` answer is `.kept(at:)`, shown as sent until the read brings its row, as a placed one is.
  It is never `failed`, so nothing offers to send it again (`retry` needs `.failed`).
- `NotificationAction.notice`: the "Waiting to send" branch goes (nothing produces that note any more); a held answer
  is `.kept`, which already says nothing.
- `Board.taskSaidLine` (the task message box, round 1 review): an assignee the message is held for is skipped as a
  placed one is, as on the board page. Its taskpage checks expect nil for each held form, with a could_not beside a
  held one as the control.
- LogicTests: a held row has no note and no reason; a held send is `.kept` and shown as sent; the reply notice for a
  held answer is nil. Failed and not-confirmed keep theirs (the existing checks beside them).

## Board page (web/index.html)

- `pjVerdict`: a held row says nothing (`said` and `mark` empty), as a placed one does.
- `dmRow`: no "Send now anyway" button. Its words told the person the message waits, which is what Josh does not want
  shown. `dmHeldSend`, its click wiring and CSS go with it. The server's `/thread/held` route stays (nothing else
  changes on the board).
- `sendTalk`: a send answered held takes the placed arm (box empties, nothing under it, nothing announced); the held
  arm, `DM_KEPT_HIDDEN` and its search-clear go.
- The task say-box (`tkSayPost`, found by Renet Tilley): an assignee the message is held for is skipped as a placed one
  is, so "Kosmos is keeping your message and will try to send it to X later" (and its out-of-usage and signed-out
  forms) goes. A could_not assignee is still named. Tests: `web.task-say-outcome-5842.test.js` (each held form says
  nothing; CONTROL a could_not beside it); the check that kept the page's "still has messages kept" match in step with
  `heldReceipt` goes with the match.
- Left as it is: the task activity's `kept-sent` line ("Your message to X, kept while X was out of usage, was sent once
  X was back"). It is the task's record, after the fact, of where a message went, not a note under the message. If
  Josh wants it gone too, it is one case in the activity's wording.
- Left out: project rooms. The room receipt's "X has not got it yet; Kosmos passes it on as soon as it can"
  (`pjReceiptSentence`, the #10827 follow-up line, iPhone `Board.roomHeldSay`, Android #11317) is a post's summary, not
  the note under a message the card names, and #10858 and #11317 are open cards building that line. Whether Josh's
  ruling removes it too is written on #10858 for Splinter or Josh to call; this PR does not decide it.
- `dmHeldWords` and `dmHeldAgent` had no other caller, so they go; `pjVerdict`'s `session` argument (only for
  `dmHeldAgent`) goes from it, `pjMsg` and both callers.
- Tests: `web.heldquiet-11466.test.js` (each kind of hold says nothing; CONTROL failed and not-confirmed keep theirs;
  no button; held send takes the placed arm). The removed functions' tests in `web.limitdm-5805.test.js` and
  `web.inputkeep-6774.test.js` go. `docs/browser-checks/render-dm-held-5805.js` rewritten for the new behaviour:
  22 PASS here; on main's page 12 FAIL (negative control).

## Rejected

- Friendlier words: Josh said the person never needs to know, so the fix is nothing, not better words (the card's call).
- Hiding every pending state: failed and not confirmed need the person, so they keep their notes.
- Keeping "Send now anyway": it is a second way of saying the message waits.

## Weakest point

A message held because the agent is signed out waits for a sign-in that only the person can give, and now says nothing
until it fails a day later. The agent's own card still shows it signed out, which is where the person acts; if Josh
wants the held row to say so, that is one arm back in `pjVerdict` and `parseThread`.
