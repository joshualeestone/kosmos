# kosmos#11233 slice 2: quiet hours

Slice 1 (PR #11239) told the agent when the person usually writes. This slice lets the person set quiet hours, during
which an agent's answer still lands at once but the phone is not buzzed until they end.

## Decisions

- **A setting, off by default:** `quietHours` in the board's settings.json, `null` (off) or `{ from, to }`, whole
  hours 0 to 23, `from !== to`, on the person's clock (the settings `timezone`, else this computer's zone). Saved
  through POST /api/settings like every other field, returned by GET.
- **What it holds: the `replied` phone push only.** needs_you, posted and ready are not touched (urgent stays out of
  scope by construction). The message itself lands at once; only its push waits.
- **When quiet hours end, one push:** the newest held `replied` event, sent through the same gates as any push at
  that moment (switch, kind, level). Not a bundled "N messages" notice: the words of a push are the coordinator's,
  keyed by kind, and a new kind is a coordinator change. The icon number already counts what waits. Changed from the
  01:21 design comment; said on the card.
- **A board restart during quiet hours drops the held push.** The messages are all in the conversation; only the buzz
  is lost. Not persisted: a pending push written to disk would need its own expiry and recovery for a small gain.
- **Kept separate from the company policy's quiet hours (#6239)**, which stop typing into agents.
- **Where it shows:**
  - Settings, in the Phone notifications box: a Quiet hours row with a switch and from/to hour pickers.
  - `kosmos reply`, at send time: "Sent. It is your person's quiet hours until 7am, so their phone is not buzzed until
    then; they see it now only if they open Kosmos."
  - `kosmos reply --status` while the hold lasts: after slice 1 merges (both touch that route).
- **To the person:** nothing extra on the message.

## Files

- engine/quiethours.js (new): validSetting, settingFrom, quietNow, endsAt, hourWord.
- server.js: the settings field; the reply route's sent sentence.
- engine/phonenotify.js: hold a replied push during quiet hours, send the newest at the end.
- web/index.html: the Settings row.
- Tests: engine/quiethours-11233.test.js, server.quiethours-11233.test.js, a phonenotify test.

## Pictures

The Settings row, light and dark, desktop and phone, through /design-shots, on the card before the PR.

## Weakest premise

That a person who sets quiet hours wants the answer to land silently rather than be held back entirely. A held-back
message is worse for someone awake at the screen, which is why the words land at once; if Josh wants the message
itself held, that is a change in the reply route, not here.
