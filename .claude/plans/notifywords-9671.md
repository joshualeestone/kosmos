# kosmos#9671: Josh's words for phone notifications (12-01 20:11 and 20:13 CST), word for word

## Change
- iPhone Agents card (AgentsView.swift notifyAsk): "Get notifications from your agents" / "Kosmos will notify you when an
  agent sends you a message or needs something from you." Buttons unchanged.
- Main phone-notifications switch, iPhone Settings (SettingsLogic masterLabel, masterNote when on) and the board's
  Settings (web/index.html #phone-notify-row): "Agent Notifications" / Josh's line. The board keeps its two following
  sentences (on by default once connected; choose below), which describe behaviour, not privacy.
- Docs and the Android test checklist name the new label.

## Calls
- The promise is true: every recorded kosmos reply fires phonenotify 'replied' (server.js, the reply route), an answer
  or a message the agent starts; replied is on by default. needs_you covers "needs something". The only default-off
  kind is a room post that does not name the person, which is not a message to them.
- The old privacy line: the Kosmos+ privacy page (chaoskosmos-site privacy.html, "a record of each notification: which
  agent, what kind, which project, and when. Never the words") already states it, so per Josh's comment nothing is added.
- The Android app wraps the phone web page in kosmos-relay, whose "Notify me on this phone" confirmation says "This phone
  will be notified when an agent posts or needs you." That repo gets its own PR (review 2), so this PR stays out of
  the relay's release.

## Weakest premise
That the privacy page is where a person looks. The switch no longer says it in place.

## Tests
ios.notify-ask-words-9671.test.js pins the card's four strings in order and the board row's label and line; a one-comma
mutant, a one-letter label mutant and the old file each turn it red. ios/LogicTests/run-settings.sh asserts masterNote
exactly and the label drift against the board (46/46). web.no-email-hint-6489.test.js updated.

## Review
Round 1 (sonnet, whole branch): no blockers. Fixed: three docs named the old switch; the test now pins the board row too.
Round 2 (opus, whole branch): no blockers. Taken: the Android phone page has its own line (kosmos-relay PR, separate);
the card now lists what does not notify; two long comments wrapped. The shots are queued behind another agent's run.
