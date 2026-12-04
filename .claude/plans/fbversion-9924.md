# kosmos#9924: feedback reports carry the app version and platform

## The check the card asked for first
Does the collector already receive a version that the pull drops? No.
- **Send:** `engine/feedbacksend.js` `payload()` sends install, date, generated_at, body and consent, and no request header names a version.
- **Collector:** chaoskosmos-site `api/_feedbackcore.js` stores a fixed field list (install, date, generated_at, consent, body, received_at).
So this is three changes, not a pull change only: the send, the collector (a chaoskosmos-site PR, branch fbversion-9924), and the pull plus triage (this branch).

## This branch
1. **Written, then sent:** `feedback.write()` stamps `version:` (package.json, as createdbeacon reads it) and `platform:` (mac, windows, linux or cloud; cloud via cloudmachine.isCloudMachine) into the report header, before `generated_at`; `note()` restamps them when it adds a later note. `payload()` sends the header's values, and neither for a report written before #9924. Stamping at write, not at send, matters: a report written on 0.8.46 and re-sent after an overnight update must still say 0.8.46 (review iteration 1). Nothing else about the machine is added. The three tests that pin the payload keys now list both.
2. **Pull:** `feedbackpull.toMarkdown` writes `version:` and `platform:` header lines when the record has them, before `generated_at` (which stays the last line). A record from before writes neither: no blank lines, no guess.
3. **Reader:** `feedback.frontmatterVersion` reads both from the header only, and only well-formed values. `readFolder` (pulled reports) and `readOwn` (this computer's own) put them on each report.
4. **Triage:** each entry carries a label ("0.8.45 mac", or "version not recorded"). Each cluster lists the versions it was reported on, in numeric order, and the digest prints "reported on:" under candidates and likely-carded items, and beside each below-the-bar item.

## Not built: ask 2's "reported again on a version that contains the fix for card N"
Triage matches items to OPEN card titles only. A shipped fix's card is closed, and nothing in the triage input maps a card to the version its fix shipped in. Showing the version beside each item is the part that can be known; the person reading the digest compares it with the card's release. Weakest premise: that no such card-to-version map exists anywhere. If one turns up, this becomes a follow-up.

## Order of landing
The collector ignores fields it does not know, so the app change is safe before or after the collector change. Reports carry a version from the first app release after both are live.

## Validation (focused, per 11-30)
New engine/feedback-version-9924.test.js (5 tests). Every test that reads the changed feedback files: 48 node files plus the 3 meta tests, 1081 pass, 0 fail; test-feedback-triage.sh and test-cli-epipe-8599.sh rc 0 (queued-heavy). Collector: its whole suite 490/490.

## Review iteration 1 (fixed)
- Stamp at write, not at send (above), which also gives this computer's own reports a version.
- The collector repo's privacy page names the two new fields in its daily-report paragraph.
- Numeric version order; "version not recorded" when a result has no versions; comments corrected.
- Not done here: /admin's Reports rows could show each report's own version. A follow-up on the card.
