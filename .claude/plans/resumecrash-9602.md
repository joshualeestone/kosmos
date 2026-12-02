# resumecrash-9602: a resume after a crash is told what is waiting on the agent (kosmos#9602)

**Measured first (on the card).** On this Mac, a `kill -9` of `claude` within about 0.25 s of the Enter loses that
message from the transcript a resume loads: lost in 3 of 3 runs at 0 s, kept at 0.25 s (2 of 2) and later. A
whole-machine crash (power, panic) may lose more (unflushed writes); not measured.

**The change, server.js only.** At GET /api/away?as=waithook (the hooks' ask at a SessionStart with source `resume`),
when the newest session event is a `started` with no `stopped` after it (what a crash leaves) and it is not a /clear:
the first ask answers `{"pending":true}`. Both hooks already ask once more about 0.8 s after a `pending`
(install/kosmos-report-hook.sh, engine/kosmos-report-hook.js WAIT_RETRY_MS), so no hook changes. A second ask about the
SAME `started` row within 6 s that still finds no `stopped` answers #9239's line (open tasks for the caller's own token,
the person's unanswered messages), through a new helper openWorkNow with the same rules as the startup path. A resume
after a clean quit, a /clear, and a late `stopped` that lands between the asks are unchanged.

**Seam with April (#9601, m8014/m8015):** I do not change unansweredOf, openWorkText, contextText or the startup block;
openWorkNow duplicates that block's few lines on purpose so the two paths can change apart. No hook file is touched.

**Tests.** server.resumecrash-9602.test.js (6): the crash pair, the clean-quit and /clear controls, a late `stopped`, a
different `started` (a new crash) restarting the pair, and nothing-waiting saying nothing. server.away-9049's "a crash
after the startup is not reminded" now expects `pending` then '' (its subject, no second wait reminder, holds). All 21
away and report-hook test files: 179/179; tools/test-report-hook-source.sh passes. Mutants: no clear check, name-only
key, always pending each turn the new file red.

**Rejected.** Replaying the messages (repeats done work; #9601 chose a count and a command). A hook flag for the second
ask (touches install/kosmos, a hot file, and both hooks, when the server can tell from its own record).

**Weakest premise.** That an in-session /resume's background `stopped` lands within the hooks' 0.8 s pause. If not, that
resume gets the line once: harmless, the numbers are right either way.

## Review 1 (no BLOCKER; three WARNINGs, three NITs)

- WARNING, a crash in a session a RESUME continued was missed (a resume writes no `started`, so the newest session event
  was the earlier `stopped`) --> FIXED: unendedSession() also counts a newest `stopped` followed by automatic turn rows
  (`by: auto`, working or idle, the rows the hook writes on every turn, as sessionsSinceWait reads them). Test added, and a
  control: a resume after a quit that has not taken a turn yet is not a crash. Mutants: drop that arm (2 red), drop the
  turn requirement (5 red). One more existing assertion moved for the same reason as the first: server.away-9049's
  #9058 review-1 test asks as an in-session /resume whose `stopped` has not landed (a `stopped`, then turns), which now
  reads `pending` for one ask; it then lands its `stopped` and asserts the wait is still not reminded a third time.
- WARNING, two panes of one agent asking at once could leave one with nothing (the second ask deleted the entry)
  --> FIXED: the entry stays for its 6 s window and every ask after the first in it gets the line.
- WARNING, `kosmos away --hook --wait-only` typed by hand inside a live session now answers `pending`, then the line
  --> accepted and stated here: those are the hook's own flags (the CLI refuses --wait-only without --hook), the line is
  numbers and commands only, and #9049 already notes a hand ask answers what the next session end will say.
- NIT, a `started` row without a numeric time --> FIXED: skipped, as sessionAfter skips it.
- NIT, the 200-entry cap evicted by first insertion --> FIXED: an entry is deleted and re-set, so a live one moves last.
- NIT, two `started` rows in the same millisecond share a key --> left: the 6 s window bounds it.

## Review 2 (whole branch; no BLOCKER; two WARNINGs and two NITs, stated rather than built)

- WARNING, MISSED (fails silent): a crash on the FIRST prompt of a resumed session. The history is `stopped` with no turn
  row after it (the prompt's `working` row has not been written within the 0.25 s window measured on the card), which is
  also exactly a clean quit, so unendedSession cannot tell them apart and says nothing, as before this change. A crash
  in a run a startup began is caught even before its first turn (the newest event is `started`). Telling the first case
  apart needs another signal, such as a person's message delivered after the `stopped`; left to a follow-up on the card.
- WARNING, a false `pending` (fails noisy, harmless): a turn row that lands after the SessionEnd's `stopped` (the hook
  retries turn-end reports in the background) makes the next resume read as a crash: 0.8 s more, and #9239's line,
  whose numbers are true.
- NIT, a crash-shaped resume that also has a pending wait gets the open-work line on the second ask (it got a second
  `pending` before); no wait reminder is lost, since a reminder needs a `stopped` after the wait. A crash in a resumed
  session that HAS a remindable wait gets the reminder and not the line (the branch needs no wait). Both stated.
- NIT, the #9058 in-session /resume assertion now asks again after the `stopped` has landed; the case where it has still
  not landed at the second ask (which gets the line) is not pinned. Left: the line is counts only.
