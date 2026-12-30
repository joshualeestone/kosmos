# idlefallback-11982

Card: kosmos#11982 (follow-up to #11717, served 0.8.73).

## Problem
The re-read pass types an instructions-changed notice on its own once a debt is 6 hours old and no line carried it
(#11717's fallback). That wakes an agent that has taken no turn at all, so feedback on 0.8.80 still sees notices waking
sessions with no new work. Measured on this board (0.8.80): 4 alone in 34 hours across 3 agents, 0 in the last 25.

## Call
Past rideMs, type the notice only if the agent took a turn since the debt began (`turnSince(rows, debt.at)` over
selfreport.history). No turn: act 'quiet', the debt stays owed (rides on the next line, a start ends it, GIVE_UP_MS
expires it; the marks are untouched, so a later notice still names those sections). Unknown history (null, a throwing
reader, a cut tail that may hide rows after debt.at) types as before.

A turn: a working, needs_you, blocked or idle row after debt.at, not a person's clear (by: operator). Not started
(gateDebt ends the debt on one) and not stopped.

Rejected: dropping the fallback (loses the outside-wake case it exists for); a longer wait (still a wake).

Accepted cost (review 1): an agent's FIRST outside turn after the wait now runs on the old instructions (before, the
notice was typed at 6 hours, ahead of it); the notice reaches it at the next pass. Only later outside turns are
protected. A quiet debt is held only until QUIET_LAST_CHANCE_MS (2 days) before GIVE_UP_MS, counted from the last owe,
then typed as before. A board off for that whole window still lets it expire, as any untyped debt always could.

Weakest premise: every turn leaves a row. Also not true while the agent has its own needs_you or blocked standing (selfreport refuses
automatic rows then); the card is not idle then, and a person's clear is not counted, so those turns are found only at
the agent's next turn or in the last 2 days. And an Antigravity or Muse launch reports idle, which reads as a turn, so a
relaunch with no work is still woken (as before): filed as kosmos#11983 (those launches should report started). A runner whose turns write no busy or idle row reads as quiet and is told only
by its next Kosmos line, a restart, or the typed notice in the last 2 days before GIVE_UP_MS. Measured: 119 self-report files on this board, every tail
covers the last 7 hours, 0 unknown.

## As built
- engine/instructionreread.js: turnSince (pure, exported), the check in passOnce after the rideMs check, doc lines.
- engine/instructionreread-ride-11717.test.js: the two "types after rideMs" tests now give the agent a turn (WORKED);
  4 new tests (quiet vs control; before/operator/stopped not counted; unknown types + cut-tail control; turnSince table).
- Mutations, each red then restored (cmp): check removed (3 fail), truncation ignored (2), operator counted (1),
  stopped counted (1), rows before debt counted (3).
- 22 test files naming the pass or the module: 968 tests, 967 pass, 1 skip (Windows-only #9267).
- Review 1 (opus): no BLOCKER. W1 quiet debt could expire untold: held only until GIVE_UP_MS - rideMs, test + control,
  mutation (window removed) red. W2 first outside turn unprotected: accepted, stated in the comment and above. NITs taken:
  started wording, module header, WORKED comment. Not taken: history read twice per owed agent (64 KiB, small).
- Review 2 (sonnet): no BLOCKER. W1 6-hour last chance too short (board asleep): fixed QUIET_LAST_CHANCE_MS = 2 days.
  W2 turnSince comment overclaimed: rewritten (record with no turn rows reads quiet). NITs taken: test for last vs at,
  started row not a turn, RIDE_WAIT_MS and server.js comments. Not taken: a turn spanning the change still counts
  (documented; ignoring a bare turn-end idle would hide a turn that ran on the old file).
- Review 3 (opus): no BLOCKER, no WARNING. CONVENTION module header now names the last-chance limit. NIT taken: the
  no-turn arms assert act 'quiet'. Not taken: an arm exactly at the edge (strict <, edge types; edge+-1 pinned).
- Review 4 (sonnet): WARNING launch idle (Antigravity, Muse) counts as a turn. Verified; not a regression. Not fixed
  here: a narrower turnSince rule would read every Codex turn as quiet (Codex writes only a turn-end idle). Filed
  kosmos#11983 (report started at launch, which also ends the debt as a restart). Comment, plan and a Codex arm say so.
  NIT standing-wait gap: one sentence in the weakest premise.
- Review 5 (opus): WARNING the pass's own notice turn counted as a turn since (a section owed again during the send,
  a held section switched on, an owe inside the notice turn). Fixed: turnSince(rows, at, sent) leaves out each notice
  turn (from the send to the agent's next idle; 15 min grace with no wake row; a running one entirely), read as
  communityturn.workedSince does; server.js passes sentTimes. Notice turns older than a day (sentTimes keeps one day)
  still count. 4 tests (quiet + outside-turn control + no-reader control; spans table; server source pin). Mutations
  red: ours ignored, sent not passed, span never ends, grace unbounded, running turn not excluded, wiring removed.
  NIT not taken: history read more than once per owed agent.
- Review 6 (sonnet): W1 sentTimes kept one day while a quiet debt lasts days: recordSent keeps each agent's newest
  time for GIVE_UP_MS (communityturn windows its own reads, so more history only drops turns a notice did wake).
  W2 a notice span with no idle swallowed a later outside turn: it now ends at the first idle (a person's clear too)
  or, exclusive, a start, stop or marked turn start. NITs: Codex grace stated in the doc; doc block rewrapped.
  Tests: span ends (isolated with an unmarked outside turn after my first arms were decided by the turn-start rule:
  three mutations stayed green until then), newest kept + control. 8 mutations red.
  Pattern, against my own work: rounds 5 and 6 each found a hole in the previous round's fix.
- Review 7 (opus): WARNING the agent's own mid-turn idle ended a notice span (round 6's fix reopened round 5's failure
  for that row): a marked notice turn now ends at its marked end, an unmarked one at the first hook idle, a person's
  clear either way. Test gap (a hook idle ending the span was decided by no arm) closed. NITs: doc says "a marked
  outside turn" and names the provider-failure case; sentFile comment now says what communityturn does with the
  times; every time kept for GIVE_UP_MS (was newest only), so a second send inside one debt is known.
  Accepted (NIT 6): turnSince counts from debt.at, not the last landed send, so for a debt that survives a send an
  outside turn before that send still counts; matches the card ("since the debt began").
  Mutations red: marked span ended by any idle, unmarked by the agent's idle, only a clear ends it, keep one day,
  keep too long. 26 related files (communityturn's included): 1103 tests, 1102 pass, 1 Windows skip.
- Review 8 (sonnet, the cap): no BLOCKER. WARNING test gap: the marked/unmarked split was decided by no arm (the board's
  unmarked prompt-press idle, server.js, tells them apart): arm added, the split's removal now red. NIT: doc says an
  unmarked notice turn ends at the first idle the agent did not report itself (a press included). NOT CONVERGED at 8.
- Review 9 (opus): WARNING a notice turn ending in a provider failure (automatic blocked, no
  idle) left its span open, so a later outside turn was swallowed: an automatic blocked now ends
  it. NIT: a row before the send was taken as the notice's wake (the send time is taken before
  deliver), and the span began 60s before the send: both start at the send now (NOTICE_SLACK_MS
  gone). NIT filed as #11984 (a room post copies the turn-start sentence; history-wide, msgstatus
  too). Mutations red: no blocked end, wake slack, span slack. 26 files: 1103, 1102 pass.
- Review 10 (sonnet): WARNING a notice turn whose first report is the automatic blocked (its
  working row lost) did not end there: fixed, arm added. NIT: an arm decides the by-auto half
  (the agent's own blocked does not end it). Mutations red. Send-time and slack checks clean.
- Review 11 (opus, whole change): no BLOCKER, WARNING or CONVENTION: CONVERGED. NITs not taken:
  the doc's "the hook or the agent wrote" leaves out rows the board writes for the agent (a
  prompt press, a room post), whose behaviour is right; an UNCONFIRMED notice that never landed
  can set aside an outside turn starting within NOTICE_GRACE_MS (one protected turn lost, the
  quiet direction); a corrupt sent file loses everyone's times (predates this; the loud
  direction: one extra notice each).
