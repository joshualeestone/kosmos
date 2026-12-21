# privbox-11619: the Kosmos+ privacy box loses its explainer list

**Goal.** Settings, Kosmos+, "Private by design": keep the opening sentence, remove the explainer list (Josh 12-17: no data or privacy explainer boxes in the app; the details live in the privacy policy). Splinter widened the card on 12-21.

**Checked against the served privacy policy (installkosmos.com/privacy, 12-21):** daily report, public community posts, and projects first shared before sealing are all covered there, so those three lines go. Talking to type on a phone (Apple's or Google's speech service) is not covered, so it stays, as one sentence after the opening, until the policy says it (card filed for the privacy page). Then a one-line change removes `.plus-privacy-speech`. The speech line keeps only where the words go (the phone's speech service). It drops the old list item's "Kosmos shows when it is listening": that clause describes the screen, not where data goes, so it is the kind of explainer the 12-17 ruling takes out of the app.

**Changes.**
- `web/index.html`: the `plus-privacy` block drops "A few exceptions:" and its list; the speech line is a span of its own; the list's two CSS rules go.
- Tests rewritten to the new shape, each asserting the removed lines are gone: `web.cloudwords-4903.test.js`, `docs/browser-checks/render-cloud-signin-4903.js`, `docs/browser-checks/render-voice-4409.js` (P20).

**Not changed.** The cloud variant (no end-to-end words on a cloud machine) is kept as it was; `mobile-shots.js` keeps its `plus-privacy-10854` screen (selector unchanged).

**Verified.** cloudwords test 15/15; a mutation that puts one removed line back turns it red (14/1).

## Follow-up, same PR (12-21 10:1x)

The privacy page now names the phone's speech service (site PR #274 for #11620, served on installkosmos.com/privacy from 09:57: "Apple or Google can hear what you say when you talk to type on a phone or tablet"). So the speech sentence leaves the box too, and the box is only its opening sentence. The tests now pin that the box ends at the approval sentence and holds no speech words, on both the cloud and own-computer variants.
