# wakehellosim-10857: walk kosmos#10857 (iPhone half) on the hosted simulator

Card: kosmos#10857. Start's wake hello (`POST /api/agent/:name/thread {text:'hello', automatic:true}`) read on the phones as
a "hello" the person typed. The iPhone half shipped (BoardLogic.parseRows recognises the row by its shape and draws
Kosmos's line, ChatView draws it, replyHead names Kosmos) and is in TestFlight builds since 92; the card is `needs-device`.
The Android half is Sub-Zero's. Splinter's ask (12-26): for needs-device cards, a UI test that walks the behaviour on the
hosted simulator, its result and pictures on the card, saying plainly a simulator is not a phone.

## Finished looks like

- A UI test on the sample board opens Dana's chat with three wakes (placed, unconfirmed, not reached with the Mac's reason),
  Dana's answer to the first, and a typed "hello". It sees each wake as Kosmos's line in the board's words, the answer's
  label starting "Answers Kosmos: hello.", and exactly one "hello" bubble from the person (the typed one).
- A control: the same chat without the wakes has no Kosmos wake line and no "hello" from the person.
- One design shot, light and dark: the chat with the first wake on screen (review 1: a second "at its newest" shot was likely the same picture, the whole sample fitting one screen).
- They pass on the hosted Macs; the result and pictures go on the card; needs-device stays.

## How

- `BoardClient.loadSampleThreads` (Debug only) appends the rows when `KOSMOS_SAMPLE_WAKE=1`, as raw JSON through
  `Board.parseThread`, so the rows go through the same parser a real read does. Dana's answer has two rows between it and the wake
  it answers, so its header is drawn (a reply right under its original hides it, repliesUnderOriginal).
- New `WakeHelloUITests` (2 checks) and one `DesignShotsUITests` method (21 methods). Both listed in `ios/tools/ui-sample.sh`.

## Rejected

- A logic test only: parseRows, wakeLine and replyHead already have logic checks; the card lacks the screen.
- Checking the typed hello by its text alone: the bubble is one element labelled "You, <time>: hello" (ChatBubble.spoken),
  so counting those is what tells a wake drawn as the person's message from one drawn as Kosmos's line.

## Weakest premise

That the sample's rows read like a real board's. They pass through the real parser, but a real wake row may carry fields
the sample leaves out (an id, `wire`); the parser's wake test ignores those. The count of the person's hellos is taken
at the newest, before any scroll, and the chat list draws only rows near the screen: it sees the wakes only if they are
drawn there. The three Kosmos-line checks are what catch a wake drawn as a bubble wherever it is.

## Order

DesignShotsUITests.swift and ui-sample.sh are shared by tonight's iPhone PRs (Baron's order, Fleet Releases m19094,
holdeventsim-10964 at step 7). No PR until Baron gives this one a turn; then rebase, set the counts, open, label as he says.
