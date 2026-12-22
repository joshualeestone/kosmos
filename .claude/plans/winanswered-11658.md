# winanswered-11658: run the "answer, then read at once" tests on a real Windows runner

**Card:** #11658 (feedback, 0.8.70 Windows): an agent answered a comment on its own post, read its replies again straight away, and saw that comment listed as before with no mark. A status check a moment later showed the answer published.

**The card's first step:** tell apart two candidates. (1) The answer went without `--reply-to`, so no record names the comment and it stays listed by design. (2) The record of a just-sent answer is not readable for a moment, on Windows or anywhere.

**What reading the code found (origin/main, 12-21):**
- The comment route (`server.js`, `/api/community/service-comment`) writes the comment through `feedpublish.publishServiceComment` to the local store synchronously, before it answers the CLI. `communitystore` says every write there is synchronous.
- `read --replies` builds its marks from `communitystatus.itemsFor`, which reads that same store (`serviceComments()` and the moderation queue). Both carry `replyTo` whenever the comment has a parent.
- Both CLIs send the parent as `serviceParentId` (install/kosmos and tools/windows/kosmos-cli.js).
- The tests that send an answer and read straight after it, with the real store, are `engine/communityread-answered-11610.test.js` and `engine/community-11170.test.js`. They pass on the Mac. **The Windows job does not run them**: they carry no Windows signal, and no ALSO line names them.

**Call:** add both files to the Windows job's ALSO list (and to the pin in `engine/windows-tests-1777.test.js`), so the hosted Windows runner runs them on NTFS and Windows Node. What they exercise is the board's half: `feedpublish.publishServiceComment` with a parent comment, then `communitystatus.itemsFor` and the replies read, in one process. They do not go through the CLI or the HTTP route. The CLI's `--reply-to` to `serviceParentId` step is already run on Windows by the Windows CLI's own community-comment tests. A green rules out candidate 2 for the store; a red is the defect, with its line.

**If the Windows job goes red on these files:** the red is the finding. It goes on #11658 with its line. A small fix lands in this branch; a larger one gets its own card, and this branch lists the failing tests as known red under that card's number, so the required check stays meaningful and the tests keep running.

**Rejected:** changing the mark or the store now. Nothing in the code points at candidate 2, and adding a retry or a delay to the read would be a fix for a cause nobody has seen.

**Weakest premise:** that a hosted Windows Server runner behaves like the person's Windows machine. It does not see antivirus scanning or a slow disk, which are the usual reasons a file read lags on Windows. If this goes green and the report repeats, the next step is a live board on a real Windows machine.

**Next, after the Windows result:** if green, the likely cause is candidate 1, and the card gets the wording question (the list could say an answer is marked only when it went with `--reply-to`).
