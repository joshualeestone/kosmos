# #9649: a Windows agent's message taken in and not run (half 2 first: a reply-only turn paged the phone as unstarted)

Card #9649 (Splinter, 12-01). Two halves; half 2 first, because a false page to the person's phone is worse than none.

## Half 2: the false "never started" for a reply-only turn

Homer, 12-01 18:06 UTC: the previous turn ended 48 s before; a message was written; its `user` echo 18:06:06.618, a
text-only `assistant` 18:06:08.103, the turn's `result` 18:06:08.594 (Splinter read these on the box). At 18:11:08 the
supervisor said `message-unstarted -- 1 message taken in since 18:06:06.589Z, no turn started`, and the board paged
the phone.

### Cause: NOT the write race (ruled out by the card's own times); the leading candidate needs one more read
- A first theory, reproduced by replay, was that Claude Code's echo of the message reached the supervisor's reader
  before the write's flush callback recorded it. Review 1 showed the card's own times rule it out: the supervisor's
  record is stamped 18:06:06.589 and Claude Code dequeued the message at .592, so nothing about it could be read
  before the record. The Windows launch also runs without --replay-user-messages, so the stream likely carries no echo
  of a typed message at all. A fix for it (holding stdout events while a write is in flight) was built, reviewed and
  DROPPED: it guarded an unmeasured case and review 1 found two real defects in it (a cap that needs another line to
  fire; a capped release that forgets writes still in flight).
- What fits to the millisecond: a message from the PREVIOUS turn (ended 18:05:18.472) left uncredited. Its deadline
  was armed at that turn's end; the 18:06 write therefore armed none of its own; the 18:06 turn opened, cancelled that
  deadline and credited the OLDEST ready message (the stale one, win32streamstate.js around line 1001); the 18:06
  message was left, its deadline armed at the turn's end (18:06:08.594), and it was reported five minutes later
  (supervisor line 18:11:08.616). A replay through the real publisher with a stale entry and a record-first 18:06 gives
  exactly `{ since: <the 18:06 write>, count: 1 }`.
- Asked of Splinter (16:33): Homer's transcript for the turn that ended 18:05:18 (its start, and every queue-operation and
  user entry), to see what left a message uncredited there.

### Confirmed (Splinter's read of Homer, 16:34) and measured
- 18:01:00 and 18:01:44: two messages written during an open turn were REMOVED from Claude Code's queue (folded into
  the running turn), no turn of their own. 18:03:03.138: one written during an open turn was dequeued 33 ms after that
  turn ended and ran as its own turn.
- Measured here on Claude Code 2.1.334, same flags as the Windows launch: a message written during a text-only turn
  waits and runs as its own turn (a `result`, then a fresh `init`); one written while a tool call runs is folded and
  arrives with the tool's result (one `result` for both). Both are credited by the reader as it is; so Homer's folds
  went uncredited through some path the reader did not see (the box keeps no stream log to say which).

### Change (engine/win32streamstate.js), after review 4
- At a turn's `result`, every message still in the list is marked as written before it; one written behind that turn
  and not taken by it is also marked `behind`: no deadline is armed for it and it is never reported as not started.
- When a turn opens, the `behind` ones leave as folded if a message was written since the last result (fresh, by the
  mark, never by a clock), or if the turn opens more than QUEUE_TAKE_MS (2 s) after that result. The turn is then
  credited to the first message in the list not yet started (the list is in write order, as Claude Code takes them).
- At a process stop, a `behind` message counts as lost only within QUEUE_TAKE_MS of the last result.
- Reviews 5 and 6: when a turn opens and is credited to one message, EVERY other message not yet started is marked
  `queued` behind that turn (Claude Code's queue holds them while it runs; each is then folded into it or taken after
  it, in write order): a death in the turn counts them; they do not join it at its tool results (#8951 review 18
  measured that one written before a turn runs as its own); at its result they become `behind`. Cost, accepted: an
  unseen fold of the credited one with a queued one after it over-counts that one on a crash in this turn.
- This also retires #8951's rule that a back-to-back second write whose own turn never opens is reported: review 6
  showed a fold of it the reader did not see took a later message's credit and paged for that message.
- QUEUE_TAKE_MS: Claude Code takes a queued message 33 to 50 ms after the result (Homer; 2.1.334 here); 2 s is a
  forty-fold allowance for a slow box. Later, a message written behind the turn was folded into it and ran.
- REVERSES #8951's rule that such a message whose own turn never opens is reported: that is the folded shape, which
  Claude Code does routinely, and reporting it paged the person. Four #8951 tests are updated, each keeping a control.

### Weakest premise and accepted gaps
- QUEUE_TAKE_MS = 2 s. A queued message whose turn opens later than that on a very slow box is not credited and, if the
  process then dies, not counted lost (no page either way). A folded message whose process stops within 2 s of the
  result is counted lost (one over-report, the window main had with no limit at all).
- A message queued behind a turn (written during it, or back to back before it) that Claude Code drops while staying
  alive is no longer reported (never seen).
- A message `queued` behind a long turn is counted at ANY stop during that turn (a Restart 30 minutes in carries it),
  as main does; the deadline no longer reports it, the stop still does. Bounding it would hide real losses.
- A fresh write landing in the 33 to 50 ms before a queued one's turn opens takes that turn; no page, but a later loss
  of it would be hidden. A folded message dropped after a carried report does not end that report; the next write does.

### Tests (node --test, this Mac)
- engine/unstarted-behind-9649.test.js 12/12 (reviews 2 to 4 added: a fresh write after a result, shape 1 proved by a
  stop, three queued-then-folded messages, a late queued turn that dies, a fresh write in the result's millisecond, a
  clock stepped back, a wake-up turn long after a fold, and the deadline counting only the fresh message). Review 5 added
  QUEUE_TAKE_MS's line (1.9 s credited, 2.1 s not) and two queued behind one turn with a death in the first's turn
  (14 tests); review 6 added two back-to-back shapes; review 7, a stray result
  with no turn open (17 tests). Each new rule has a mutant that its own test
  catches: Homer 17:58 to 18:11 with the two unseen folds (no report), the queued
  shape, the folded shape, a control (a message written into an idle agent that never starts is still reported), and a
  stop within and after BEHIND_MS. On main's publisher, Homer's sequence, the folded shape and the late stop fail.
- Every test file that reads win32streamstate (23 files): 378 pass, 0 fail, 3 skipped; unstarted-8951 49/49 after the
  four updates; win32supervisor 84/84.

## Half 1 (later): the resumed session is told of, or handed, the message taken in and not run
Agreed with Ice Cream Kitty (#9602, the Mac's resume path) before building.
