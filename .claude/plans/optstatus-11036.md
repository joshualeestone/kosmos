# optstatus-11036: `kosmos reply --status` says whether the person answered your answer buttons (kosmos#11036)

**Finished looks like:** after `kosmos reply --option`, `kosmos reply --status` (text and JSON) reads "they have not answered yet" until the person taps, then names the button they tapped and when; a person who types something else reads as "answered in their own words"; a status for an agent whose replies never carried buttons reads exactly as before.

## The call (also on the card)
- A tap is sent as the person's own message in the button's words, with no mark of its own (page: dmReplyOptionPress; phone: ChatView). So the person's FIRST own message after the agent's newest reply with buttons is the answer: words equal to a button's (ends trimmed) is that button, other words are their own.
- The reply read is the newest one carrying buttons, the one the page and the phone draw them on (dmOpenOptionsAt).
- Rejected: a mark on the stored row for a tap. Page, phone and board would all change, and an older app would still send unmarked taps.
- **Weakest premise:** a typed copy of a button's words reads as a tap. Same answer, which is what the agent needs.

## The change
- engine/firstreply-nudge.js: `optionAnswer(rows, agent)`. The person's rows: their own words with a readable time, never an automatic line, a Kosmos notice or any row with a kind (the page's rule), in any delivery state. A row stored after the reply in the same millisecond is after it. `wire` is matched as well as the text (a tap of "1" that answered a menu open in the pane keeps the menu item's words as its text). `reached`: true when placed, false when it could not be placed, null when Kosmos cannot tell; the text says the last two.
- server.js, the `?status=1` arm: JSON gains `answer` only when such a reply exists; text gains one sentence.

## Tests
server.reply-status-9810.test.js: a control with no buttons (text and JSON unchanged); waiting; chose, and a later message does not change it; own words, their words not printed; an automatic line and a Kosmos notice are not the answer; the newest reply with buttons is read, and Kosmos's own notice with buttons is never the ask; a digit tap kept with `wire`; a tap that could not be placed, one unconfirmed, one placed; the same millisecond. Mutations, each failing a test: counting an automatic line, taking the last message, taking the oldest ask, never matching, no `wire` match, always reached, placed-or-not only, no same-millisecond rule, a Kosmos notice as the ask.

## Reviews
1 (opus): no blocker; warnings taken (a digit tap answering a pane menu; a tap that did not reach the session); nits taken (same millisecond, any kind). 2 (sonnet): no blocker; warnings taken (comment and plan; unconfirmed is "cannot tell", not "did not"); nits taken (a test leaned on another test's agent; a Kosmos notice with buttons). Declined: time order against the page's list order (the store appends in time order; a held message stored late is the case the time sort exists for).
