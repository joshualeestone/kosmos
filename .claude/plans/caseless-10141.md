# caseless-10141: an agent's name matches without regard to capitals on every platform, removed agents included

Card #10141 (Mona Lisa, from the node suite's hosted Linux run for #10135). Splinter's call, on the card.

## Decision (as of review 2)
- server.js: the restart lookup (GET .../restart?resolve=1) and the restart guard (POST .../restart) match the removed
  list without case on every platform (they did only on darwin and win32).
- engine/remove.js removedOtherCase (new): the removed name a name matches in other capitals. Creation refuses on it,
  naming the removed spelling. isRemoved STAYS EXACT (review 2): before #8112 and #8177 Kosmos recorded removals in
  capitals for agents still running in lowercase, and a caseless isRemoved would read those live agents as removed
  (win32inbox would advance past their messages; startingAgent and sendGate too).
- engine/create.js nameHeld: a worker folder whose name differs only by capitals holds the name (folderOtherCase,
  a readdir of the workers root; createAgentInner reads it again with folderListed: a few reads per create, harmless), and creation says it is another agent's folder, by its spelling.
- server.agent-restart-removed-8071.test.js: its Linux arm expected the old behaviour; now one rule on every platform.

## Rejected
- Leaving Linux case-sensitive as intended: a person on Linux would get a different answer for the same typing.
- Folding case in workerDir itself: workerDir's comment explains folder spelling is kept on purpose (remove.js tests).

## Weakest premise
That the restart guard folding case on Linux hurts nobody: an old capital removed record (pre-#8112) beside a live
lowercase agent would now refuse that agent's Restart on Linux, as it already did on a Mac and Windows. Kosmos-made
names are lowercase (NAME_RE), so a new pair cannot arise.

## Not done here
- tools/node-macos-only.txt is on #10135's branch, not on main: the two files come off it there (told Mona).
- A leftover job (systemd unit) in other capitals with no folder does not hold the name; only folders are folded.

## Tests
engine/caseless-10141.test.js: isRemoved both ways round with a control; createAgent refuses leo beside a removed Leo;
folderOtherCase and nameHeld for an adopted Leo, with controls. The two server files pass with the platform faked to
linux (failed 2 on main the same way). Mutants: isRemoved exact (2 red), folderOtherCase exact (1 red), lookup
Mac-only (server-as-linux red). nameHeld without the fold stays green on this Mac only (its disk folds case); the
nameHeld assertion turns it red on Linux CI.

#### Iteration 1: Round 1 (Sonnet, blind)
- [WARNING, reasoned] A pair already on Linux's removed list that differs only by capitals (Leo and leo): restore and
  forget checked `!isRemoved(clean)` after writing, so the other spelling's record made them report failure. Fixed:
  both check this record exactly. Test: forget('Leo') with both on the list succeeds and leaves leo; the old check red.
  Existing live pairs on Linux (two adopted folders) are accepted as the weakest premise above: the removed one now
  covers both in the restart guard and the board's hiding.
- [NIT] messages.js still matches the removed list exactly for delivery. Not changed: the card names the restart lookup,
  the guard and creation, and delivery to a removed agent is its own behaviour on every platform.
- [NIT] nameHeld's assertion proves nothing on a case-folding disk. Accepted; folderOtherCase's own assertions cover it,
  and Linux CI runs it for real.
- [NIT] The dead ternary in the server lookup. Fixed.

#### Iteration 2: Round 2 (Opus, blind, whole branch; tested Linux on a case-sensitive APFS image)
- [WARNING, reasoned] A caseless isRemoved changes Mac and Windows too: old capital records (pre-#8112/#8177) beside
  live lowercase agents would read them as removed in win32inbox (messages lost), startingAgent, sendGate and
  delete-leftover's words. Fixed by the narrower design above: isRemoved exact again, removedOtherCase only for
  creation. A test pins isRemoved exact (a caseless isRemoved turns it red). Round 1's restore/forget change is reverted
  with it (no longer needed: their check is exact again), so round 2's untested-restore warning goes with it.
- [NIT] The plan said the board's hiding goes through isRemoved; it does not (exact sets in server.js). Corrected.
- [NIT] An other-case LIVE folder got "its folder was left behind". Fixed: "there is already an agent folder called Leo,
  and names that differ only by capitals are the same name to Kosmos". Tested where the disk keeps case.
- [NIT] The guard's second clause repeats isRemoved: no longer, isRemoved is exact again, and the clause is the fold.
- [NIT] dry-run not restored in a finally: the forget test is gone.
Mutants: removedOtherCase exact (2 red), isRemoved caseless (2 red), creation ignoring other case (1), folderOtherCase
exact (1). Faked-linux server files pass; main's fail.

#### Iteration 3: Round 3 (Sonnet, blind, whole branch)
- [WARNING, measured] The other-case folder sentence never ran on a case-folding disk (it hung on existsSync). Fixed: the
  spelling comes from the folder listing on any disk, and the test asserts the sentence everywhere; dropping the branch
  turns it red on this Mac.
- [WARNING, reasoned] The server guard folds case while isRemoved does not: deliberate (the card's call), now said in
  both comments. Weakest premise above.
- Found while fixing: teamseed.test pins create's exact removed-list sentence as text, and the combined sentence broke it.
  The other-case refusal is now its own return with its own words ("Leo is on your removed list, and names that differ
  only by capitals are the same name to Kosmos ..."); the exact sentence is unchanged.
- [NIT] teamseed's and setup-assistant's pre-checks stay exact; createAgent's refusal holds for both. Accepted.
- [NIT] nameHeld reads the workers root once when the exact folder is absent; folders recorded elsewhere are not
  scanned. Accepted.

#### Iteration 4: Round 4 (Opus, blind, whole branch)
- [BLOCKER, measured] web.delete-leftover.test.js pins "delete what was left of it" in create.js at 5; the
  removed-in-other-capitals arm made 6. Fixed: the count is 6, with #10141 beside it (that arm does offer the way out).
- [WARNING, measured] An old capital record (Leo) beside a live leo: creating leo was sent to the removed list. Fixed:
  the exact refusals run first (removed exact, then the name's own folder and job), and both other-case refusals after.
  "Own folder" comes from the listing (folderListed), since a case-folding disk answers existsSync for Leo. Test added;
  moving the removed check back before the exact ones turns it red.
- [NIT] Job exact, folder only in other capitals: now the job sentence (no folder of its own), not "half made". Fixed by
  the same split.
- [NIT] removedOtherCase answered an exact name too. Fixed: other capitals only; asserted.
- [NIT] Folders leo AND Leo both present (Linux only): leo gets its own folder's sentence; the Leo sibling is not named.
  Accepted; a mutant that ignores the listing survives here for that reason (this disk cannot hold both).
- [NIT] Guide seeding on Linux beside an adopted, capitalised guide now stops instead of making a second guide. Accepted.

#### Iteration 5: Round 5 (Sonnet, blind, whole branch)
- [WARNING, measured] On a Mac, a live Leo (folder and launchd job) with leo asked: existsSync folds both paths, ownFolder
  is false, and the job arm said "still set to start ... though there is no folder for it", which is false. Fixed: the
  other-capitals folder refusal runs before the job arm. Test added (folder Leo plus its plist); the previous order turns
  it red. On Linux the unit path is case-sensitive, so the same test reaches the same sentence there.
- [NIT] The job arm's comment was wrong on a folding disk. Rewritten with the fix.

#### Iteration 6: Round 6 (Opus, blind, whole branch; a table of every combination, measured on this disk and a modelled case-sensitive one)
- Every combination with no other-capitals element answers exactly as main, on both disks (measured).
- [WARNING, measured] Remove keeps a removed agent's folder, so a removed Leo almost always still has its Leo folder:
  leo then got the other-capitals folder sentence, which neither says Leo was removed nor how to free the name. Fixed:
  the removed-in-other-capitals refusal runs before the folder one (when leo has no folder of its own). Test added; the
  previous order turns it red.
- [NIT] The restart guard on Linux beside an old capital record: the weakest premise, accepted.
- [NIT] A Linux unit in other capitals with no folder does not hold the name: listed under Not done.
- [NIT] The plan's readdir wording: corrected.

#### Iteration 7: Round 7 (Sonnet, blind, whole branch; 27 combinations x 3 configurations, against origin/main)
- Every row with no other-capitals element: identical to main (measured).
- [WARNING, measured] No folder, leo's OWN leftover job, removed Leo: the removed-list sentence's way out left leo's job
  holding the name. Fixed: the removed arm steps aside when the job is leo's own; the job arm's words answer. Test added.
- [NIT, reasoned] folderOtherCase counted a stray FILE called Leo. Fixed: folders and links only. Asserted.
- [NIT] An other-capitals folder beside leo's own leftover job: "Pick another name" does not mention the job. Accepted
  (true, and the name is not free either way).

#### Iteration 8: Round 8 (Opus, blind, whole branch, the last round)
- No BLOCKER, no WARNING. Converged. Measured: every combination (own and other-capitals folder, job, removed record)
  on this disk with Mac and Linux job paths and on a modelled case-sensitive disk, 36 rows each: no row without an
  other-capitals element differs from main; nothing main refused is now allowed; the three new refusals are the card's.
  444 + 749 + 45 tests across the files that read create.js, remove.js or server.js as text, 0 failures.
- [NIT] Linux, removed Leo with its kept folder AND leo's own leftover unit: the removed-list sentence's way out leaves
  the unit. Accepted (refused either way; the arm-3 twin of round 7's accepted note).
- [NIT] Mac, removed Leo with only its plist left: the job sentence, as on main. Accepted (not a regression).
- [NIT] folderListed compares a normalised dirname with the raw AGENT_WORKFORCE_WORKERS; a trailing slash there gives
  main's wording. Accepted (the default root is built with join; wording only).
- [NIT] An extra blank line. Accepted (no code change after the last round).

#### After round 8: one mechanical change, found by pre-pr (not reviewed; the 8 rounds were used)
- pre-pr's engine/windows-tests-1777 (kosmos#9753): server.agent-restart-removed-8071.test.js ran on Windows before and
  was no longer selected, because its only win32 line was the Linux arm this branch rewrote. Added to ALSO_ROOT in
  tools/windows-tests.js with that reason: the restart guard's case fold runs on Windows too. One list entry, no code.
