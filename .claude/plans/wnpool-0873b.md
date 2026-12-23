# wnpool-0873b: 0.8.73's What's New (the freeze PR)

Baron named Mona Lisa cutter for 0.8.73 (Fleet Releases m18254, 12-23 09:2x CST); Splinter agreed (m18255). This PR is
the freeze: 0.8.73 freezes at its merge.

## Finished looks like
`web/whats-new.json` names 0.8.73 with three highlights, built by `node tools/whats-new-pool.js build 0.8.73` from
`release/whats-new-pool.json`, each one true of what 0.8.73 ships, in words that match the screen.

## Change
Three pending items added to the pool, `since` 0.8.73, then the build. Prod 0.8.72 is already recorded (#11739).

1. **Ask an agent how it is going** (Mac only, rank 1): #11736 (Mac Talk bar's "How is it going?"), #11701 (the
   progress route). The button's own words are quoted. The iPhone half (#11737) ships with the iPhone app, not here.
2. **Presenting hides more** (rank 2): #11720 (join, Claude sign-in and one-time code fields), #11740 (the whole
   invitation, Gemini paste fields, the scan preview, the restore code), #11661 (the phone remote shows a Presenting
   sign). The line names codes, invitations and the phone, the parts a person would notice.
3. **Unread counts come back after a chat** (rank 3): #11762 (kosmos#11757).

## Rejected
- The iPhone Home Screen widget (#11660) and iPhone Talk (#11737, #11759): they reach people through the iPhone app's
  own release, not this desktop build.
- Instructions-changed notices no longer waking an idle agent (#11723): a person does not see it.
- The room listing's time zone (#11753) and the Mac download message (#11755): true but small; three is enough.

## Weakest premise
#11661 draws the Presenting sign only on the board opened in a phone's browser, so the line says "the board on your
phone" (round 1), not "your phone". A person who only uses the iPhone app may still look for it there.

## Checks
- `whats-new-pool.js prod-check`: pool and prod agree on 0.8.72, Mac and Windows.
- `whats-new-check.js 0.8.73`: 3 highlights (mac 3, windows 2).
- `tools.whats-new-pool-5711.test.js` 20/20; the six `*whatsnew*` page tests, 0 failed.
