# replyoptsim-10699: walk kosmos#10699 (iPhone, answers on a reply) on the hosted simulator

Card: kosmos#10699, part 2: `kosmos reply --option` answers drawn as buttons on the iPhone, a tap sending the answer.
The iPhone half shipped (BoardLogic.parseReplyOptions and openOptionsRow, ChatView's ReplyOptionsView and answerWith) and
is in TestFlight builds since 92; the card is `needs-device`; the Android half is Sub-Zero's. Part 1 (several files in one
message) is already drawn in a sample chat (Cleo's two-file message) and is not walked here. Splinter's ask (12-26): for
needs-device cards, a UI test that walks the behaviour on the hosted simulator, its result and pictures on the card,
saying plainly a simulator is not a phone.

## Finished looks like

- A UI test on the sample board opens Dana's chat whose newest reply offers two answers, sees both as buttons, taps one,
  sees it sent as the person's own message (not as a reply to a message, and not the other answer), and sees the buttons
  gone once the chat reads again.
- A control: the same chat without the answers draws no button with their words.
- One design shot, light and dark: the reply with its buttons.
- They pass on the hosted Macs; the result and the picture go on the card; needs-device stays.

## How

- `BoardClient.loadSampleThreads` (Debug only) appends Dana's reply with `options` when `KOSMOS_SAMPLE_OPTIONS=1`, as raw
  JSON through `Board.parseThread`. A tap goes through `client.post`, and a sample chat's send lands in the sample thread
  (sampleSend), so the read after it has the person's row and openOptionsRow returns nothing.
- New `ReplyOptionsUITests` (2 checks) and one `DesignShotsUITests` method (21 methods). Both listed in `ios/tools/ui-sample.sh`.

## Rejected

- Walking part 1 too: Cleo's sample chat already draws a two-file message; a new test for it would repeat that sample.
- A new sample agent for the answers: Dana's chat is what the other chat tests open, and the rows are added only behind
  their own variable.

## Weakest premise

That a sample send stands in for the Mac's. The tap goes through the real post path up to `deliver`, which hands a sample
chat to `sampleSend` instead of the network, so the request body a real Mac receives is not seen here. The buttons going away depends on the chat reading again after the send, which
`answerWith` does.

## Order

DesignShotsUITests.swift and ui-sample.sh are shared by tonight's iPhone PRs (Baron's order, Fleet Releases m19094; mine
holdeventsim-10964 at step 7 and wakehellosim-10857 at step 8). No PR until Baron gives this one a turn.
