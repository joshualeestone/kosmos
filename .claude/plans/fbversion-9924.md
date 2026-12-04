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
4. **Triage:** each entry carries a label ("0.8.45 mac", or "version not recorded"). Each cluster lists the versions it was reported on, in numeric order, and the digest prints "last written on:" under candidates and likely-carded items, and beside each below-the-bar item.

## Not built: ask 2's "reported again on a version that contains the fix for card N"
Triage matches items to OPEN card titles only. A shipped fix's card is closed, and nothing in the triage input maps a card to the version its fix shipped in. Showing the version beside each item is the part that can be known; the person reading the digest compares it with the card's release. Weakest premise: that no such card-to-version map exists anywhere. If one turns up, this becomes a follow-up.

## Order of landing
**The chaoskosmos-site PR merges first**, then this one. The fields alone would be safe in either order (the collector ignores fields it does not know), but `CONSENT_VERSION` 2026-12-04 names the privacy wording that only the site PR publishes, so no released app may send that tag before the page says it. Reports carry a version from the first app release after both are live.

## Validation (focused, per 11-30)
New engine/feedback-version-9924.test.js (11 tests by the end of review). Every test that reads the changed feedback files: 48 node files plus the 3 meta tests, 1081 pass, 0 fail; test-feedback-triage.sh and test-cli-epipe-8599.sh rc 0 (queued-heavy). Collector: its whole suite 490/490.

## Review iteration 1 (fixed)
- Stamp at write, not at send (above), which also gives this computer's own reports a version.
- The collector repo's privacy page names the two new fields in its daily-report paragraph.
- Numeric version order; "version not recorded" when a result has no versions; comments corrected.
- Not done here: /admin's Reports rows could show each report's own version. A follow-up on the card.

## Review iteration 2 (fixed, and one premise named)
- `note()` restamps through `restampVersion()`, one step: before `generated_at`, or before the closing `---` if a header has none. Tested on a header from before #9924 (the upgrade path every install takes) and on a hostile stored value through the pull.
- **Weakest premise, named:** the header holds the version that LAST touched the report. On a day with two writers across an update, the earlier writer's items are labelled with the newer version. A per-section version would be exact; it is not built because the report is one day's note, an update mid-day is rare, and the label then errs towards "the fault was seen on the newer version", which the second writer's touch makes at least partly true. If triage shows this misleading in practice, stamp per section.
- How the focused set was chosen: every `*.test.js` and `tools/test-*.sh` that names feedback.js, feedbackpull, feedbacksend, feedback-triage, renderDigest, reportsForTriage or `feedback triage` (50 files), plus the three repo-wide meta tests.

## Review iteration 3 (fixed)
- `CONSENT_VERSION` bumped to 2026-12-04: the privacy page now names what travels with the report, and the tag says which wording a report went out under. The tag only travels; nothing asks the person again when it changes.
- The below-the-bar line is tested for both branches; `freshSince` (the #admin digest) keeps each report's version; a result without `on` prints "version not recorded".
- The helpers moved above write()'s doc comment.

## Review iteration 4 (fixed)
- The digest says "last written on", not "reported on": the stamp is the version that last wrote to the report (the named premise), and the label now says so.
- Landing order: the site PR first, because of the consent tag (above).
- The two platform lists name each other.
