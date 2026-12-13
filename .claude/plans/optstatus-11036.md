# optstatus-11036: `kosmos reply --status` says whether the person answered your answer buttons (kosmos#11036)

**Finished looks like:** after `kosmos reply --option`, `kosmos reply --status` (text and JSON) reads "they have not answered yet" until the person taps, then names the button they tapped and when; a person who types something else reads as "answered in their own words"; a status for an agent whose replies never carried buttons reads exactly as before.

## The call (also on the card)
- A tap is sent as the person's own message in the button's words, with no mark of its own (page: dmReplyOptionPress; phone: ChatView). So the person's FIRST own message after the agent's newest reply with buttons is the answer: words equal to a button's (ends trimmed) is that button, other words are their own.
- The reply read is the newest one carrying buttons, the one the page and the phone draw them on (dmOpenOptionsAt).
- Rejected: a mark on the stored row for a tap. Page, phone and board would all change, and an older app would still send unmarked taps.
- **Weakest premise:** a typed copy of a button's words reads as a tap. Same answer, which is what the agent needs.

## The change
- engine/firstreply-nudge.js: `optionAnswer(rows, agent)`, using the person's rows as personOwes counts them (no automatic line, no Kosmos notice, no question card).
- server.js, the `?status=1` arm: JSON gains `answer` only when such a reply exists; text gains one sentence.

## Tests
server.reply-status-9810.test.js: a control with no buttons (text and JSON unchanged), waiting, chose (and a later message does not change it), own words (their words not printed), an automatic line and a Kosmos notice are not the answer, and the newest reply with buttons is the one read. Mutations: counting an automatic line, taking the last message, taking the oldest ask, never matching: each fails a test.
