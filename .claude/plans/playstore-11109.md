# playstore-11109: the Google Play listing's pictures and reviewer access (kosmos#11109)

## Done when
`docs/play-listing.md` names five new pictures of the native app with their hashes and alt text, the files are in the
repo, and the reviewer access text has no placeholder and no private value.

## Decisions
- The dark set: Josh's pick, 2026-12-15 20:32 CST. Splinter sees the final files before the merge.
- Headlines and look are the approved App Store set's. The screens are the native Android app's own, captured on a hosted
  emulator with the #11225 tab bar fix.
- Reviewer access follows the iPhone review's notes: one account, its values only in Play Console and the private secrets
  map, and four checks to run before a submission.
- Weakest premise: the reviewer steps were read from the code (review 1 corrected the Allow step), not yet walked on a
  clean Android phone; check 3 in the document is that walk. The 500 character limit is from memory.
- Not here: uploading to Play Console, which waits for the release that carries the native app.
