# importswords-10240: say where the imports question comes from (kosmos#10240)

## The problem

A person with two Claude accounts in Kosmos: the first account's own instructions (`~/.claude/CLAUDE.md`) pull in other
files with `@` lines. Every new agent on the SECOND account stops at Claude Code's "Allow external CLAUDE.md file
imports?". Measured by Baron on kosmos#9079 (2026-12-06, two arms): on a second account Claude Code reads
`~/.claude/CLAUDE.md` as a parent folder's project file, because Kosmos keeps agent folders under the home folder, and
a project file that imports from outside the working folder is what the question is for.

Kosmos already shows the question on the agent's page (kosmos#8039): "<name> is waiting on one question. Its
instructions use files from outside its folder. Continue without them and <name> starts now; it just will not read
those files." with one button, Continue without them. Those words are true and do not say WHERE the files come from,
so a person who wrote no import into this agent's instructions cannot tell what is being asked or why every new agent
asks it.

## What this builds (the card's option 1)

When Kosmos can tell that the files the question lists are the ones the home folder's `.claude/CLAUDE.md` imports, and
the agent runs on another Claude account than the one that folder belongs to, the page's sentence says so and says
what each answer does. Otherwise the sentence is today's, unchanged.

- `engine/importsfrom.js` (new, read-only, no writes):
  - `listedImports(screenText)`: the absolute paths under the dialog's "External imports:" row.
  - `homeImportTargets(home)`: the files `<home>/.claude/CLAUDE.md` imports with `@` lines, resolved (`~/`, absolute,
    or relative to that file's folder), following imports of imports up to five deep, skipping code blocks and code
    spans. Capped in size and count.
  - `fromHomeInstructions(screenText, {home, configDir, agentDir})`: true only when at least one path is listed, EVERY
    listed path is one of those targets (compared as written and by real path), `configDir` is a whole path and is not
    `<home>/.claude`, and the agent's own folder (when given) is really under the home folder.
- `engine/create.js`: `importsFromHome(name, screenText)` beside `importsBoardCanAnswer`: reads the agent's launch job
  for its account folder, passes the agent's own folder, and asks the module. Any failure is false.
- `server.js`: the agent page's GET carries `importsFromHome` beside `importsAsk`, from the same fresh capture.
- `web/index.html`: when `importsFromHome`, the label reads (name filled in):
  "<name> is waiting on one question. The files it asks about are the ones that the CLAUDE.md file in the .claude
  folder of your home folder brings in. An agent that runs on another account reads that file as a shared one, and asks before
  using what it names. Continue without them and <name> starts now; it just will not read those files. To let it read
  them, answer Yes in its terminal on the computer it runs on. Either answer is kept for this agent's folder only; an
  agent in another folder is asked for itself."

## Decisions

- **Kosmos still never answers it.** Option 3 on the card is rejected there and here; `carryExternalImports` says why.
- **Attribution by content, not by guess.** The words appear only when every listed file is one the home instructions
  import. If the heading has scrolled out of the capture, or any listed file is not among them, the sentence is
  today's. Rejected: saying it whenever the agent is on a second account; that would be wrong for an
  agent whose own instructions import outside files.
- **No Yes button.** The page keeps one button. Rejected: adding "Allow them" to the page; pressing Yes for the person
  from the board is a second way to answer a safety question, and #8039 decided the board offers only the answer that
  reads nothing.
- **Option 2 (tell the person once when a second account is connected) is not built here.** It needs a place in the
  connect flow and its own words; said on the card.
- **"Kept for this agent only"**: Claude Code stores the answer per folder in the account's own config (status.js,
  the #6063 note, read on 2.1.296; Baron's 12-05 reading on 2.1.337 found the two keys per folder entry).

## Weakest premise

That the list on screen and the `@` lines parse the same way Claude Code parses them. An import Claude Code reads and
mine does not gives today's sentence, the safe direction. The other direction is NOT safe by construction (review
round 2 corrected my first wording): a wrong yes remains when the home instructions name a file in a place Claude
Code does not treat as an import (prose my reader takes for one), and the agent's own instructions really import
that same file. Then "named in the CLAUDE.md" is still true and "asks before using what it names" is not. Fenced
code, indented code, code spans and HTML comments are skipped to narrow that. What would change it: a Claude Code
version that lists the importing file instead of the imported ones, or draws the dialog differently (the reader
then says no, and the person gets today's sentence).

## Not measured, said now

- A second account that has its own `CLAUDE.md` (Baron's open arm on #9079).
- Windows and Linux hosts (the module uses the home folder and path rules of the machine it runs on; tests cover
  POSIX paths, and the Windows arm is a unit test on path shapes only).
- The page read through a board with a real agent on a second account, and Continue without them pressed there.
  NOT RUN. What was run instead is under "The real arm" below.
- "answer Yes in its terminal on the computer it runs on": nothing checks that the person can reach that terminal.
- Windows: `readJobVerdict` runs on each page read while the question is up (the cost declineAgentImports already
  pays on a press). Not timed there.

## Validation

- `engine/importsfrom.test.js` (new, 16 tests): the listed paths and the shapes that are refused; the targets
  (relative, `~/`, absolute, nested, code skipped); the limits (depth, size, count, the cap, the kept reading); the
  refusals of `fromHomeInstructions` (a listed file not in the set, the default account, an account folder that is
  not a whole path, an agent folder outside the home folder, a listed path outside the home folder that links in).
- the GET arm in `server.decline-imports-8039.test.js`; the page words are pinned by the browser check
  `render-imports-recovery-8039.js`, which reads the shipped page (no separate source-reading test).
- existing: engine/chat.imports-idle-8039, engine/trust.decline-imports-8039, server.decline-imports-8039,
  engine/status.test.js, web tests that name `d-qask-imports`.
- surface gate and browser-check gate on the committed branch; the full suite through the queue.

## The real arm (2026-12-06, Claude Code 2.1.337, a private tmux server, no turn taken)

CORRECTION to what this plan first said. I wrote that this computer's agents show the question because they run on
second accounts and the home instructions import four files. Measured, they do NOT: a real Claude Code on a second
account, in a new folder under the home folder, went straight to its prompt. Every account folder here has a
CLAUDE.md that is a link to the home one, so Claude Code already has that file as the account's own instructions.
A second account with no such file is the case on the card (and Baron's on kosmos#9079).

So the arm was run with a throwaway parent folder standing in for the home folder: its `.claude/CLAUDE.md` imports
four files (two beside it, one by a relative path, one by a whole path), and Claude Code was started on a second
account in a folder under it.
- The real question came up and listed the four files. The test fixture's dialog is now that screen.
- The module, given that screen, that parent as the home folder and the second account: yes. With the agent's
  folder: yes.
- Controls, same screen, all no: the account folder is the parent's own `.claude`; no account folder; the REAL home
  folder (it imports other files); a home whose file names three of the four (yes again when the fourth is added);
  an agent folder outside the parent.
- Answered No in the terminal: Claude Code went to its prompt and recorded the answer under that one folder's entry
  in the account's config.
- Started again in a second folder under the same parent, same account: it asked again, for itself. Answered Yes
  there: recorded as allowed under the second folder's entry only; the first folder's entry still says not allowed.
  That is what "kept for this agent's folder only; an agent in another folder is asked for itself" rests on, for
  both answers.
- The real home instructions through the module: the four import lines are found, five files read, 2 ms.
Not part of it: the board, the page, and the button. Those are the server test and the browser check, on fixtures.

## Review round 2 (2026-12-06, blind, read only): 0 BLOCKER, 1 MAJOR, 8 MINOR, 2 NIT

- MAJOR, fixed: reading the `@` words took the code out again for every match, so the cost grew with the square of
  the count: 18 seconds for a 15,000-word file under the size limit, on a page read that repeats (the reviewer's
  measurement; my round 1 "fixed" line was wrong, the cap was applied after the slow part). The code is taken out
  once and the reading stops at the cap: 15,000 words now take 8 ms.
- MINOR, fixed: an older heading left without its answer rows could be taken for the live dialog's. The question row
  must stand above the heading with no path between, and between the list and the answer rows there must be no
  other path and no second question row.
- MINOR, fixed: indented code, and a long fence closed early by a shorter one inside it, were read as imports.
- MINOR, fixed: nothing checked that the agent's folder is under the home folder. It is now passed and judged by its
  real path.
- MINOR, fixed: a change to an imported file was believed for up to ten seconds. Every file the reading opened is
  checked for size and time on each call. The kept reading is no longer handed out (a copy is), and at most eight
  home folders are kept.
- MINOR, fixed: an account folder that is not a whole path ("~/.claude" unexpanded) read as a second account.
- MINOR, fixed: tests that could not fail. The loop, depth, size, file-count, age, link and copy arms now each go red
  under their own mutation (19 mutations of the module and one of create.js, all red, each refused if its target is
  not found exactly once). The server test has the same list answered yes, then no for an agent folder outside the
  home folder and no for the default account.
- MINOR, fixed in words: "so other agents on that account ask too" was a prediction; it now says an agent in another
  folder is asked for itself. "Another Claude account" became "another account" (an agent can run on a compatible
  provider's folder). Left as said above: nobody checks the person can reach the terminal.
- MINOR, fixed in words: the claims this plan and the module's comment made that the code did not bear out (see
  "Weakest premise", and "name with an `@` word" where it said "import").
- NIT, fixed: a file outside the home folder named by the home instructions is counted but never opened or resolved.
- NIT, said above: the Windows job read on each page read.

## Review round 3 (2026-12-06, blind, read only): 0 BLOCKER, 2 MAJOR, 6 MINOR, 3 NIT

- MAJOR, fixed: taking trailing punctuation off an `@` word by pattern was quadratic on one long word (34 seconds at
  255 KB, the reviewer's measurement). It is cut from the end by position.
- MAJOR, fixed: taking HTML comments out by pattern was quadratic on openers with no closer (2 seconds at 255 KB).
  They are taken out by position, and one that never closes takes the rest of the file.
  Both are the round 2 MAJOR's class one step over, which I fixed by the instance. This time every pass over a
  file's text was read for its cost, and one test feeds six hostile 255 KB texts through the reader with a bound.
- MINOR, fixed: the cap on `@` words was per file, and a spent budget turned back into a full one (16,190 taken
  where the plan said 256). It is on all files together.
- MINOR, fixed: an account whose own CLAUDE.md is a link to the home one got the new sentence. Claude Code does not
  ask because of the home file there (what "The real arm" measured on this computer), so that is now a no.
- MINOR, fixed: the whole-list rule stopped checking at the blank row under the list. The rows after it must be the
  dialog's own, in order: the Important paragraph, the No row, the Yes row straight after. A later Claude Code that
  draws it differently gets the plain sentence.
- MINOR, fixed: "only files under the home folder are opened" was judged by spelling, so a link to another disk was
  followed. It is judged by real path too. The module's comment no longer says a hang cannot happen: resolving a
  path across a dead mount under the home folder can still wait.
- MINOR, fixed in part and said: a fence inside a quote is now skipped. NOT skipped, and now said in the module: a
  code span between double backticks or over two rows, a `<pre>` block, a comment closed another way.
- MINOR, fixed: seven mutations the tests did not catch. Five now go red (the colour codes, the box marks, the cap,
  the kept-homes limit, the account folder as a link). One line was dead and one check was redundant; both are
  gone. Left pinned by nothing, and said here: the real-path arm of the account-folder comparison (the linked
  CLAUDE.md rule now refuses the same case first), and the spelling check that keeps a file outside the home folder
  from being resolved at all (its effect is which disk is touched, which no test here observes).
- NIT, fixed: the default-account arm of the server test had no premise (the box was never offered to it). It is
  offered now and asserted.
- NIT, fixed: a clock set back kept the reading for as long as the clock stayed back. Left: a link repointed to a
  file the reading did not open is seen up to ten seconds late.
- NIT, fixed in words: "named in the CLAUDE.md file" also covered files that only an imported file names; it now
  says the files that file "brings in". The Yes half of "either answer is kept for this agent's folder" is now
  measured (see "The real arm").
- Mutations after this round: 31 of the module and one of create.js, all red, each refused if its target is not
  found exactly once.

## Review round 1 (2026-12-06, blind, read only): 0 BLOCKER, 1 MAJOR, 8 MINOR, 3 NIT

- MAJOR, fixed: a list cut short still counted as "every listed file" (a home import followed by a row that is not an
  absolute path, such as "and 3 more"). The list is now taken only when it is whole: it ends at a blank row; any other
  row, or the screen ending inside it, is no.
- MINOR, fixed: an older answered dialog's heading could be used when the live dialog drew without one. The heading
  must be followed by exactly one set of answer rows.
- MINOR, fixed: the home `.claude` in another letter case read as a second account on a Mac. Compared through the
  native real path, and without case on Mac and Windows.
- MINOR, fixed: no cap on `@` words (a 250 KB file of words naming nothing cost 2.6 s per poll, the reviewer's
  measurement). At most 256 are taken, and the reading is kept for ten seconds while the home file's size and time
  are unchanged. Left: a change to an imported file alone is seen up to ten seconds late.
- MINOR, fixed: listed paths are resolved through links only when they are under the home folder, and the list is
  capped at 64 rows.
- MINOR, fixed in words: the module's comment claimed the `@` reading fails toward saying less. It over-reads in some
  places; the comment now says what that can and cannot cause. HTML comments are skipped.
- MINOR, fixed: "your first Claude account" was not checked by anything. The sentence now names the file, not an
  account. "Asks again" became "other agents on that account ask too", and "this agent only" became "this agent's
  folder only", since the answer is kept by folder.
- MINOR, fixed: this plan promised a source-reading page test that did not exist; the line now says the browser check
  pins the words.
- MINOR, said in the code: an agent on the default account whose tmux server pins it to another account folder gets
  the plain sentence.
- NITs: "this computer" in this plan; a function replacement in the server test.

## Review round 4 (blind, read only, at 4adb8eac77): 0 BLOCKER, 2 MAJOR, 3 MINOR, 3 NIT

The reviewer measured every pass. The file passes were clean (82 hostile runs, 16 ms at most). Two costs were not:

1. **MAJOR, fixed.** The pass over a SCREEN row was quadratic: the pattern that cut trailing spaces and frame bars
   was tried from every place in a long run of them (one row of 100,000 spaces, 5.6 seconds; 300 rows of 3,000, 1.5
   seconds). Rounds 2 and 3 fixed the file passes and I wrote "every pass is linear" about files only; the row pass
   was the same class one function away. Now cut by position, and a row over 4,096 characters is not read (it comes
   back as text no rule accepts, never as a blank row). Test: four hostile screens, each under 400 ms with the
   dialog still read after them, and a padded list row is a no.
2. **MAJOR, fixed.** The limits multiplied: 64 files of 256 KB is 16 MB in one synchronous read (1.4 seconds), again
   every ten seconds. One walk now stops opening files once about a megabyte is read. Test: twenty 200 KB imports,
   between five and eight opened, all twenty still listed.
3. MINOR, partly fixed. 22 mutations of the module left its tests green. Closed: the cap inside the loop (the test's
   bound was 512 and is now 258). Left and said: the stamp reduced to size only or time only; the code-span fixture;
   four of the dialog-shape checks that overlap one another; the as-written match (every fixture path also matches
   by real path); the letter-case fold on this platform. Each is a wrong no or a redundant check, never a wrong yes.
4. MINOR, corrected here. Round 3's line "one line was dead and one check was redundant; both are gone" was too
   strong: other overlapping checks remain (the dialog-shape ones above). They are kept on purpose, as belts.
5. MINOR, fixed. An account whose own CLAUDE.md brings the home one in with an `@` got yes. Not measured against
   Claude Code, so it now gets the plain sentence, with a control (importing another file from there is still yes).
6. NITs. The header now says the home file itself is opened wherever its link leads. Left: `homeImportTargets`
   throws on a home that is not a string (no caller passes one; `fromHomeInstructions` catches); a file with
   CR-only line ends and a comment glued to an `@` can read as an import (inside the stated remaining wrong yes).

Mutations after round 4: eight new ones red (row limit, long row as blank, total cap, size not counted, the
importing account, the frame bar, the cap line, the linked account); 29 of the earlier 31 red again; the other two
name lines this round rewrote, and their cases are among the eight.

## Review round 5 (blind, read only, at 6530d2419a): 0 BLOCKER, 3 MAJOR, 3 MINOR, 2 NIT

Round 4's own fix was the first finding. Four rounds running had a cost defect one step from the last fix, so this
round's fix is one choke point and not another instance.

1. **MAJOR, fixed.** Round 4's new refusal read the account's CLAUDE.md and resolved up to 256 of its `@` words
   through links on EVERY call, kept nowhere (1.4 seconds with paths 460 folders deep, even with no dialog drawn).
2. **MAJOR, fixed.** The same lines resolved paths anywhere on disk, so an ordinary `@/Volumes/NAS/team.md` in the
   account file on a dead share would hold the server on every poll.
3. **MAJOR, fixed.** Deep real-path lookups in the walk and for the listed rows, older than round 4 and never
   measured: 841 ms cold, 212 ms on every call, 1.8 seconds with everything at once.

   **The fix for all three:** `real()` is the only place a path is resolved through links, and it now refuses any
   path over 256 characters (such a path has no real path here, which is a no; it still counts as written). The
   account check no longer resolves anything: it asks only whether the account's own CLAUDE.md has ANY `@` import,
   reads that file only when it is really under the home folder, and keeps the answer until the file's size or time
   changes (one stat per call). Test: 250 imports and 60 listed rows 900 characters deep, one call under 400 ms.
4. MINOR, fixed by the stricter rule. The round 4 refusal was one level deep and capped (the home file as the 257th
   word, or reached through another file, still got yes). Any import at all in the account's CLAUDE.md is now a no.
   **This is a known wrong no, and the real arm shows it:** the account Claude Code really ran on there has a
   CLAUDE.md with imports, Claude Code asked all the same, and the reader now says no for it. A person whose second
   account has an importing CLAUDE.md of its own keeps the old sentence.
5. MINOR, fixed. The header said only files under the home folder are opened; it now names the account's file too.
6. MINOR, fixed. An account folder or an agent folder INSIDE the home `.claude` got yes and was never measured:
   both are a no now, each with a control.
7. NITs, left and said. A link under the home folder to a file that is never opened can be repointed and still
   answer yes for up to ten seconds. The row length limit counts colour codes before removing them (a wrong no,
   and the capture carries none today).

Mutations for this round: seven, all red (the length limit, the account refusal, its refresh, both folders inside
the home `.claude`, an account file outside the home folder vouched for; the last was green until a test for it
was added). The real captures read again under these rules: yes for an account with no CLAUDE.md of its own, no
for the four controls and for the importing account (`realarm-10240/probe-r5.js`).

## Review round 6 (blind, read only, at 889c752251): 1 BLOCKER, 2 MAJOR, 3 MINOR, 2 NIT. The design changed.

Round 5's "one choke point" did not close the cost class, and it opened wrong yeses. This is the fifth round with a
cost defect next to the last fix. Each round I capped one more INPUT (a file's size, a word count, a row's length,
a path's length); the cost was never a property of one input. So this round changes what is bounded: the call.

1. **BLOCKER, fixed by a time budget.** A 66-character path that leads through a chain of 28 links cost 170 ms per
   lookup, and the caps allowed hundreds: 8.6 to 11.5 seconds a call, measured. Now one call has a budget of 150 ms.
   Every disk operation in the module (a path resolved through links, a stat, a read) checks it first; once spent,
   the answer is no, and it stays no for that agent for ten seconds with no disk work at all. So a call costs at
   most the budget plus one operation, then nothing. **Measured with the reviewer's own probe** (their fixture, the
   new module): cold calls 204, 179 and 252 ms where they were 8,637 to 11,460; the next calls 0 ms.
2. **MAJOR, fixed.** Over the length limit, `real()` answered "no real path", which four refusals read as "not a
   link" (a wrong yes for a long account or agent folder). Too long is now a no for the whole call, and the limit is
   1,024 characters, which is as long as a path can be on a Mac, so it is a belt and cannot be reached there.
3. **MAJOR, fixed.** Up to five lookups ran before the screen was read. The screen is read first now; a call with
   no whole list on screen touches no disk (the reviewer's probe: 0.01 ms).
4. MINOR, fixed. The header claimed `real()` was the only place a link is followed. It now says what bounds the
   work and what does not: ONE operation can still wait on a dead mount, as any file read in the server can.
5. MINOR, said. A listed row or `@` word spelled under the home folder that leads to a dead share is still
   touched once; then the budget is spent and the agent is refused for ten seconds. Not kept longer than that.
6. MINOR, fixed. The kept account reading keys on the file's number and change time too.
7. NITs. On a Mac or Linux a row that does not start at the root is a no (unpinned: no test builds the file it
   would need). The screen's size is the capture's to cap.

**Weakest premise now:** that 150 ms is the right budget. On a loaded computer an honest home folder could run out
and get the old sentence for ten seconds (a wrong no, then right again). The tests run with a minute for that
reason and set the product's budget only where the budget is the subject.

Mutations for this round: the budget never started, a refusal not remembered, a remembered refusal ignored, and
`real()` not asking the budget: all red.

## Review round 7 (blind, read only, at 48ec5d1b73): 0 BLOCKER, 2 MAJOR, 4 MINOR, 3 NIT

The budget held for one agent: worst single call 333 ms on the worst fixture (one lookup alone is 160 ms there),
about 1.1 to 1.3 seconds a minute. An ordinary setup: 1.9 ms cold, 0.15 ms warm, yes both times. No refusal was
skipped by reading the screen first.

1. **MAJOR, fixed.** `real()` still turned every failure into "nothing there". A short link to a folder whose real
   path is too long to return fails to resolve while its file opens and reads, so two refusals were skipped (a
   wrong yes, measured). Only "no such file" and "not a folder" are a null now; any other failure is a no for the
   call. Test: an account folder that is a loop of links is a no; a folder that is simply not there is still
   another account.
2. **MAJOR, fixed.** The ten-second hold was eight wide, so nine stuck agents evicted one another and each paid
   again every poll (2 to 3 seconds a round, measured). It is 512 wide. Test: twelve refused agents, none touches
   the disk in the next round.
3. MINOR, fixed. A call that finished just under the budget was never held and paid again on every poll (2.5
   seconds a minute, measured). Any call that takes 30 ms or more now has its answer held for ten seconds for that
   agent and that list. An ordinary call takes a millisecond or two and is never held, so a change on disk is
   still seen at once there. **Unpinned:** no test makes a call slow on purpose; the two mutations of the hold
   that are tested are the refusal ones.
4. MINOR, said. A cut walk keeps nothing, so on a STEADILY slow disk (5 ms or more for every operation: a network
   home folder) the answer is a permanent no, and with jitter the sentence can change in ten-second blocks. Both
   sentences are true; the plain one is the fallback. Not fixed: keeping half a walk is how a wrong yes gets in.
5. MINOR, fixed. The exported reader no longer throws. A home file with one `@` word over 1,024 characters still
   refuses the whole call (a permanent wrong no for that home; not an ordinary one).
6. MINOR, fixed. A held answer ages by the absolute time difference, so a clock set back cannot hold it for the
   size of the jump.
7. NITs. The read after a stat asks the budget again. The hold's key is joined with a character no path holds.
   The screen is still scanned before the budget starts; it is linear and the capture caps its size.

Mutations for this round: every lookup failure a null; the hold eight wide; a refused agent not held; the exported
reader throwing. All four red (two were green until their tests were tightened).

## Review round 8, the last (blind, read only, at 1fcfa868cd): 0 BLOCKER, 0 MAJOR, 2 MINOR, 2 NIT. "Ship: yes."

Measured by the reviewer: the ordinary case (four imports, a second account with no CLAUDE.md, an agent folder under
the home folder) is yes cold in 4.4 ms and warm in 0.7 ms, and no for seven controls; no single call passed 332 ms
on the worst fixture; the total does not grow with polling; round 7's claims hold.

1. MINOR, fixed after the round. An import on an indented list row of the ACCOUNT's own CLAUDE.md was dropped as
   code, so the "account imports anything" refusal was skipped (reading less made the answer yes there). The
   account check now takes any `@` that starts a word in the raw text.
2. MINOR, fixed after the round. A refused walk of the home files was held agent by agent, so twenty agents of one
   pathological home each paid the budget again (4 seconds a round). It is held for the home folder too.
3. NIT, said. One import the server may not look at (no permission) now refuses the whole home for good: a wrong no.
4. NIT, fixed. An answer is held as "slow" only when its key is under 8,192 characters, so the hold cannot grow to
   tens of megabytes on a hostile screen.

**The fixes to 1, 2 and 4 are NOT reviewed.** Eight rounds is the limit unless a blocker is open, and none is. Each
has a test and a mutation that goes red (the account check reading after dropping code; a refused walk not held
for the home). The full suite runs on the final head before the pull request.

## What eight rounds cost, in one paragraph

Rounds 2 to 6 each found the page read could be held for seconds, each time next to the last fix. I capped inputs
five times (a pass, a word count, a row, a file total, a path length) before bounding the call itself. The rule I
take from it: for work that runs on a repeating read, bound the TIME first and the inputs second.

## After the full suite of 15:02 CST (red on one guard, fixed)

The full suite on dd6277f1a3 ended 35264 tests, 34602 pass, 1 fail: `engine.reachable.test.js` named
`homeImportTargets` and `_test` as exported, tested and reachable from no screen. True: since the review rounds the
page asks only `fromHomeInstructions`. Both are now inside one named seam, `importsFromForTests`, excused in the
guard with its reason. No behaviour changed; the module's tests, the guard and the server test are green (37), and
the full suite runs again on this head.
