# kosmos#11233 slice 2: quiet hours

Slice 1 (PR #11239) told the agent when the person usually writes. This slice lets the person set quiet hours, during
which an agent's answer still lands at once but the phone is not buzzed until they end.

## Decisions

- **A setting, off by default:** `quietHours` in the board's settings.json, `null` (off) or `{ from, to }`, whole
  hours 0 to 23, `from !== to`, on the person's clock (the settings `timezone`, else this computer's zone). When no
  `timezone` is saved yet, the page saves the browser's own with the first hours (as paintYouTz already does when
  nothing was ever saved), so "Hours are in your time zone" holds for a person viewing a board on another computer. Saved
  through POST /api/settings like every other field, returned by GET.
- **What it holds: the `replied` phone push only.** needs_you, posted and ready are not touched (urgent stays out of
  scope by construction). The message itself lands at once; only its push waits.
- **When quiet hours end, one push:** the newest held `replied` event, sent through the same gates as any push at
  that moment (switch, kind, level). Not a bundled "N messages" notice: the words of a push are the coordinator's,
  keyed by kind, and a new kind is a coordinator change. The icon number already counts what waits. Changed from the
  01:21 design comment; said on the card.
- **The hold wakes at least every five minutes** and asks the quiet hours again, as they are then (review round 1): a
  timer's clock stops while the computer sleeps, and the person may move or switch off the hours meanwhile. A
  settings change looks again at once. Each agent's answer waits on its own: a Mac showing it takes it out at once,
  the person having written to that agent takes it out at the end, and the newest still waiting is the one that goes.
  At the end a Mac in use gets its usual chance to show it first (kosmos#9827), and the icon number is counted again
  whenever an answer starts or stops waiting.
  Known limit: a push already in the 10847 gathering window, or in the Mac-in-use wait, when quiet hours start can
  still go just after the start (at most REPLY_WINDOW_MS or MAC_HOLD_MS late). Only a new answer is checked against
  the hours.
- **The end is the first quarter hour outside the hours,** so a night whose end hour is skipped by a clock change
  ends at the next hour, not a day later.
- **A board restart during quiet hours drops the held push.** The messages are all in the conversation; only the buzz
  is lost. Not persisted: a pending push written to disk would need its own expiry and recovery for a small gain.
- **Kept separate from the company policy's quiet hours (#6239)**, which stop typing into agents.
- **Where it shows:**
  - Settings > Notifications, its own Quiet hours box below Phone notifications: a switch and from/to hour pickers.
    Off and on again keeps the last hours while the page is open; words from Mona Lisa's design review.
  - `kosmos reply`, at send time, only when this reply's push is the one held: "It is your person's quiet hours until
    7am their time, so their phone is not buzzed for it now. When quiet hours end, one notification goes, for the
    newest answer they have not answered, or seen on a Mac." (Review round 7: reading it in the phone app or a browser
    is not known to the board, so the sentence names only what the board can see. Review round 6: an answer the person already saw on a Mac, or answered
    by writing to the agent, is dropped, so the sentence promises nothing for it. Review round 2: one push for the whole board, so a sentence promising this answer's
    own push would be untrue once another agent answers.) It names the end endsAt gives, so a skipped hour is named right.
  - `kosmos reply --status` while the hold lasts: after slice 1 merges (both touch that route).
- **To the person:** nothing extra on the message.

## Files

- engine/quiethours.js (new): validSetting, settingFrom, quietNow, endsAt, hourWord, heldSentence.
- server.js: the settings field (a change rechecks the held push); the reply route's sentence.
- engine/phonenotify.js: hold a replied push during quiet hours, send the newest at the end.
- web/index.html: the Settings row.
- Tests: engine/quiethours-11233.test.js, server.quiethours-11233.test.js (the hold through the board's own routes),
  the two CLI tests, and docs/browser-checks/render-quiethours-11233.js.

## Pictures

The Settings row, light and dark, desktop and phone, through /design-shots, on the card before the PR.

## Weakest premise

That a person who sets quiet hours wants the answer to land silently rather than be held back entirely. A held-back
message is worse for someone awake at the screen, which is why the words land at once; if Josh wants the message
itself held, that is a change in the reply route, not here.
