# resumetell-9649: kosmos#9649 half 1, a restarted Windows session is told what its last process lost

Agreed with April (m8220, m8222, card comment 2026-12-01 23:04Z); taken over by Ice Cream Kitty at Splinter's ask, 17:20 CST.
Half 2 (the false page) is April's branch unstartedreply-9649; this branch is off main and rebases once that merges.

## What
- engine/win32streamstate.js: `wrote()` returns a key per message; `stopped()` carries the keys of the messages that never
  ran (at most 50, newest kept); `started()` returns them, carried ones included (review 1 S1); `wroteUntracked()` marks
  the next turn as the told line's, which credits no message (review 2).
- engine/win32supervisor.js keeps the board-written header of each message it writes (50 kept, by the stream's key, never the words). When a
  start carries a newly lost batch, the new session's first message is one line: how many, each header with its time, and
  the reader for each kind (the person's: `kosmos inbox --since`; a room post: `kosmos room <project-id> --post <id>`; a
  colleague's `kosmos msg`: no reader exists, so answer it from its header or ask again), and "do not repeat finished work".
  The task log says `told-lost`.
- A line the supervisor wrote itself is marked, so if the next process dies on it too, it is neither counted nor listed.

## Rejected
- Replaying the lost messages: replaying can repeat work (#9601's and #9602's choice).
- `kosmos away` as the one reader: its window is the newest startup's, not checked for a crash resume.
- Changing server.js: #9602's crash line (SessionStart resume, waithook) stays as it is; it says what waits on the agent
  overall, this says what this process lost. Both kept (April and I agreed).

## Weakest premises (current, after review 2)
- That the first turn a fresh process opens after the told line is that line's (stdin order: the told line is written
  first into a fresh process, before any channel send can reach it).
- That a header is the board's: only a line opening `[message from your operator|colleague` or `[from your operator`
  is taken, and messages.js neutralises those openings inside a message's own words.
- That `kosmos inbox --since <since>` shows a person's message that was held and typed in later: inbox filters on the
  row's time, which may be earlier than the write. Not confirmed (review 2 nit); the line also names the header.

## Review 1 (opus, blind): 3 blockers, 4 should-fix, 3 nits. Redesigned.
- B1 (the told line looped: a death on it was a new loss, told again every restart), S2, S3: the told line is now written
  UNTRACKED. The stream never counts it, so it can neither grow the report nor be told about. Each message is told at most
  TELLS_PER_MESSAGE (2) times: the second covers a told session that died before reading it (N2, a resume that found no
  conversation, then a fresh start), and no more.
- B3 (by position, a message answered between two lost ones was named and the lost one left out): matched BY KEY.
  wrote() returns a key per message; stopped() carries the keys that never ran (carried in, or this process's own not
  started or died with it, reported ones included); started() returns them.
- B2 (a told turn that crashed dropped the original): the carried report and its keys stay (the told line is not a
  write after the report), so the next session is told once more (the second try).
- S1 (deadline-reported, then died: never told): started() returns carried keys too, not only a fresh loss; the
  supervisor's own count of tells decides.
- S4: tests for each: B3's exact shape through the real deadline, S1, B1 bounded with the report count flat, B2, and the
  task log's count. Mutants, each red: matching by position, a counted told line, no cap, a cap of 1.
- N1: the whole-room header '[from your operator in project' is matched. N3 (told before the trust check): unchanged; the
  line waits behind a trust prompt, harmless now that a death on it cannot loop.

## Review 2 (opus, whole branch): 1 blocker, 3 should-fix, nits. All taken.
- B1: the told turn was credited to a message written while the process started, which was then lost unsaid if it died in
  its own turn (a regression from main). Now `wroteUntracked()` marks the next turn as the told line's: it credits no message.
- S2: stale carried keys re-told a handled message. `lostKeys` is cleared when review 17 narrows a report and in endReport.
- S3 (decided, pinned): the told turn ending well clears the restart mark: it is the restarted agent working. The lost
  message stays on the card until a real later message.
- S4: tests pin the `a &&` guard (a death inside the report's hold) and the turn-first death; the person clause too.
  Mutants, each red: no told-turn flag, no stale clear, no guard, no died window, the clause always on.
- Nits: a second tell is worded about the messages, not the session that just ended; tells map evicts in a loop.

## Review 3 (opus, whole branch): no blocker, 2 should-fix, 5 nits.
- S1 (more than 200 carried keys evicted the tell count and the loop came back): carried keys capped at 50, newest kept.
  Test: 250 lost messages, ten deaths, two tells.
- S2: the endReport clear is pinned by a test (a carried report that ended, then a deadline report, then a death).
- N1: a told line answered with no turn opening (an error result) clears the told mark, so the next real turn is credited.
- N2: the retell words only when every message was told before; the task log's count is pinned.
- N3: '[background from your colleague' is a header; a room post the person addressed (its header names a project) gets no
  inbox clause; the whole-room header is tested.
- N4 (a failed told write uses one of the two tells): accepted. The task log says "could not be told", and a write that
  fails means the process is gone, which the second tell covers.
- N5: the What section above is corrected.
Mutants, each red: no endReport clear, no key cap, no result clear, retell on some, no retell branch, the log counting the
unfiltered keys, the old header pattern, the clause for any operator header.

## Review 4 (opus, whole branch): no blocker, 2 should-fix, 6 nits.
- S1 (a message told again after the told session read it and finished, on any later death before a real message): when
  the told turn ends well (the restart mark's own rule: reached the model, no error), the carried keys are cleared. The
  card's report stays (review 2 S3). A told turn that dies before ending is still retold (the second try).
- S2: tests pin that a message whose turn ran past the lost window is not named, that a `]` in the words never carries
  them, and that over the cap the newest are told.
- N1: the words no longer say nothing answered it ("before it finished with it ... may not have been answered. If you
  already answered one, leave it"). N2: a long header is cut in the middle and keeps how to answer. N3: "Kosmos here:".
  N4: the "never started on" wording and the time are tested. Accepted: the eviction bounds (reasoned by the reviewer: a
  carried key is never evicted), and N5's two harmless survivors.
Mutants, each red: no told-turn clear, the died window always true, the header pattern without `]` excluded, oldest kept,
a head-only cut, the crash wording forced.

## Review 5 (opus, whole branch): no blocker, 1 should-fix, nits.
- S1, and a CORRECTION to the mutant lists above: review 4's clear (a told turn that ended well) masked three guards, so
  "no stale clear", "no guard" and "no endReport clear" SURVIVED at review 4's head although the lists say red. Each round's
  list was true at that round's head only. New tests end the told turn in an error, so each guard is the only one standing;
  the told-turn clear's three error arms (is_error, api_error, an error subtype) and the carried (not fresh) second tell are
  tested too.
- N1 (a message written during the told turn reset reachedModel, so a read told line was told again): the told turn keeps
  its own reach (toldReached). Tested.
- Accepted: the guard in wroteUntracked and child === target on the told branch (unreachable with a synchronous flush; kept
  as defence), the eviction bounds, the dedupe filter (dead: keys are unique per publisher; kept as defence), the
  "all N / one" no-header wording, and the premise that Claude Code answers a told line with a turn or a result (first
  weakest premise above; unmeasured on the box).

**Mutants at THIS head (610b1e7fa3 + review 5), all 29 from every round re-run together, every one red:** the endReport
clear, the review-17 clear, the `a &&` guard, the told clear ignoring is_error / api_error / the error subtype, the told
clear on reachedModel, no told clear, keys only for a fresh loss, the died window off and always on, oldest kept, no key
cap, no told flag, no result clear of the flag, wroteUntracked a no-op, the told line counted, matching by position, no
tell cap, a cap of 1, the header pattern leaking words, the old header pattern, the clause for any operator header, the
clause always, retell on some, the log counting unfiltered keys, a head-only cut, the crash wording forced, no tell at all.
The runner: scratch muts.py (each mutant applied to one file, the test file run, the file restored and compared).

## Review 6 (opus, whole branch): no blocker, no behaviour bug; 2 should-fix (test gaps), 4 nits.
- S1, S2: tests for a told turn the model refused (an api error message, then a result without is_error) and for a wake-up
  turn after a told turn that errored; neither counts as reading the told line. Mutants: toldReached not required,
  inToldTurn never cleared; both red.
- Accepted: the heads cap and the tells eviction have no test (both bounded under the 50-key carried cap, reasoned by
  reviews 4 and 6); `toldReached = false` after a told turn is dead on a fresh process, kept as defence; a header over 400
  characters (a project name over about 100) is listed as "no header", which still counts it.
**All 31 mutants re-run together at this head: every one red.**

## Review 7 (opus, whole branch, final-style): no blocker, 1 should-fix, nits.
- S1 (a message written while the told session booted was marked ready, so it could not join the told turn at a tool
  boundary and was later reported unstarted though it ran; main credited it): a write while the told line is pending is
  not ready, so it waits behind the told turn as behind any open turn. Tests: it joins at a tool boundary and is credited;
  CONTROL, with no tool call it opens the next turn. Mutant "boot write ready" red.
- Nits: the two doc comments my inserts displaced are back above send() and wrote(). Accepted: when a refused told turn is
  followed by an unrelated message that dies, the second tell names only that message (the card's own rule, review 2 S2).
- Callers: nothing depends on the old undefined returns of started() and wrote() (checked by the reviewer).
**All 32 mutants re-run together at this head: every one red.**

## Review 8 (opus, whole branch, the last round under the 8-round cap): 1 BLOCKER, no should-fix, 2 nits.
- B1 (review 7 made it): a message written while the told line was pending stayed not ready if the told line got only
  an error result, so its own turn credited nothing and the deadline reported it as not run (main: credited). Now a
  result that clears a pending told line with no turn open makes the messages behind it ready again. Test, and mutant
  "no ready restore on told result" red. Fixed past the cap because it was a BLOCKER (Splinter's rule).
- Nits, to a follow-up card rather than a ninth round: the `[sent automatically on this computer` opening is not a
  header (listed as "no header"), and the boot-write premise (a line queued before the told turn joins it at a tool
  boundary like one written during it) is unmeasured on Windows.
**All 33 mutants re-run together at this head: every one red.**

## After the cap: Splinter's ruling 12-01 18:21, on April's read of round 8's fix
April read round 8's fix (SOUND, the test fails without it) and named a seam with her #9658: review 7 made a message
written behind the pending told line joinable at the told turn's tool call, against #8951 review 18's measured rule that
a message written before a turn opens runs as its own turn (#9658 encodes that as `queued`). Splinter ruled: keep review
18's rule in both cases.
- Implemented by REVERTING review 7's change: such a message is `ready` (main's own rule, `ready: !open`). The told turn
  credits nothing (toldPending) and a ready message never joins at a tool boundary, so it opens and is credited by its own
  next turn. Round 8's ready-restore and the flag I first added for this became unnecessary and are removed; less code
  than before, and main's rule untouched in wrote().
- Tests: a told turn with a tool call, the message written while the process booted, its own turn opening 20 s later and
  the process dying 2 s into it: told (joined at the tool call it would have been credited 22 s earlier and missed). And
  run as its own turn, it is credited and never reported unstarted. Round 8's test still passes.
- Mutants: round 7's behaviour (not ready behind the told line) is now a mutant, red. All 32 re-run together: every one red.
