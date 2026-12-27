# holdeventsim-10964: walk kosmos#10964 on the hosted simulator

Card: kosmos#10964 (iPhone task page: a hold that waits for an outside event cannot be cleared from the phone). The app
change merged in PR #11000 (12-13) and is in TestFlight builds since 92. The card is `needs-device`. Splinter's ask
(12-26): for needs-device cards, write a UI test that walks the behaviour on the hosted simulator (never the fleet Mac),
run it, and post the result and pictures on the card, saying plainly that a simulator is not a phone.

## Finished looks like

- A UI test on the sample board opens task 4 on an agent's hold that waits for an outside event, sees "Waiting for: <event>.",
  chooses Nothing in particular in Wait for, presses Save, and sees "Saved.", the event line gone, the task still on hold
  and its reason kept. The menu no longer offers "An outside event".
- A control on the same page leaves the form as it is (choosing the stored event again): Save stays off and the event stays.
- Two design shots, light and dark: the held page with the event line and Save on screen, and the page after the clear.
- Both run on the hosted Macs (ios.yml UI jobs) and pass; the result and pictures go on the card; needs-device stays.

## How

- `TaskPageView.sampleHold` (Debug only, inside the sample Mac block) starts as that hold when `KOSMOS_SAMPLE_HOLDEVENT=1`:
  `onHoldUntil {event}`, `holdUntil {words, met:false}`, `onHoldBecause`, set by an agent (`onHoldByPerson:false`). The
  sample Mac's existing `sampleHolding` already treats a Save with no `until` as clearing it and keeps the reason, as the
  engine does, so no new write path is needed.
- New `TaskHoldEventUITests` (2 checks) and one `DesignShotsUITests` method (21 methods). Both listed in
  `ios/tools/ui-sample.sh`.

## Rejected

- A logic-only test: the logic for the event case is already covered by the logic suite (PR #11000); what the card lacks
  is the screen.
- Seeding the hold through a new sample task: task 4 already has the sample Mac's hold store and its page; a second store
  would be a second path to keep honest.

## Weakest premise

That the sample's seeded hold reads like a real agent's hold to the page. It goes through the same parser
(`Board.taskHold`) a real read does, so the page's lines and the form's choices come from the real code; only the source of
the JSON differs. A real board's `holdUntil` for an event may carry fields the sample leaves out (`at`, #10958); the date
case is not walked here.

## Order

DesignShotsUITests.swift and ui-sample.sh are shared by several open PRs tonight (Baron's iPhone order, Fleet Releases
m19094). This PR waits for its turn: no PR is opened (a new ios/ PR runs its UI jobs on its first push) until Baron gives
it a turn, then it is rebased, its counts set, pushed, and labelled as he says.
