# privsearch-11677: declare the /giphy search words as Search History (iPhone 1.1)

Addresses #11677. Stacked on talkstrings-11677 (PR #11747) until it merges.

## Finished means
The App Privacy notes table and the app's privacy manifest both declare Search History (linked, not used for
tracking, App Functionality), the privacy manifest test passes on the pair, and the PR waits in the pool, held,
until Josh answers UNSURE 7. Build 95 carries it.

## Decision
- Built with Splinter's pick (12-22 17:51): Search History, LINKED. It is the cautious answer: right after a search,
  the person's computer fetches the chosen picture from GIPHY from their home address, so GIPHY could match the two.
- Not merged before Josh answers (Splinter asked him at 17:36). If he picks not linked: the manifest entry's Linked
  becomes false, the "linked: yes" line gets an exception, and ios.privacy-manifest-7352.test.js learns it.
- Rejected: waiting for his answer before building (Splinter: his answer should cost minutes, not a review loop);
  building "not linked" first (needs the test changed, the bigger diff, for the less cautious answer).

## The change
- `ios/Kosmos/PrivacyInfo.xcprivacy`: one NSPrivacyCollectedDataTypes entry, SearchHistory, linked true, tracking
  false, App Functionality.
- `ios/store/privacy-label.md`: a Search History row; the GIF words' path moves from "Not collected" to a paragraph
  under the table; "search history" leaves the "None found" list; UNSURE 7 says what was built and what changes if
  Josh picks the other answer; the proposed-exception note on the "linked: yes" line is removed (every row is linked).

## Weakest premise
That declaring Search History is right at all. It rests on Apple counting what a partner (GIPHY) receives, and on
matching the Google Play answer. Josh can also answer "do not declare"; then this PR closes unmerged.

## Measured
- node --test ios.privacy-manifest-7352.test.js: 7 pass. Control: with the entry missing from the manifest (my first
  insert landed in the wrong array), the test failed "the manifest and the label declare different data types".
- plutil -lint on the manifest: OK.
- The 50-character limit: kosmos-relay coordinator/src/gifs.rs MAX_QUERY_CHARS = 50 (origin/main 02068bb34c).

## Josh's answers (12-23 10:13, via Splinter 10:20)
- UNSURE 7: Search History declared NOT linked. The label's table gains a "Linked to the person" column (only Search
  History is No); the manifest says Linked false; the 7352 test reads the column and matches the manifest to it
  (a flipped answer fails it: control run).
- UNSURE 8: Kosmos Cloud people's data declared, matching the Play packet's NEW rows: Name, Emails or Text Messages
  (conversations, fetched mail), Photos or Videos, Audio Data; Other User Content widened (files, profile, calendar).
  Manifest declares the same eleven types.
- The label ends with the exact App Store Connect answers for whoever submits 1.1.
- Weakest point: Apple has no type for agent chat; Emails or Text Messages is the closest (Other User Content also
  defensible).
