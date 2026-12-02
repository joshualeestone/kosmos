# #9605: a Mac startup greeting the board gave no 200 to is said at a later prompt

The Mac half of #9601. The startup greeting (/api/away?as=hook&at=startup: what could not reach the agent, its own
last wait, and #9239's line with the person's unanswered messages) is asked by `kosmos away --hook` with a 1 s curl
cap. A read that did not get a 200 printed nothing, and the greeting was lost with no sign.

## Measured / reasoned
- Measured: `kosmos away` on this Mac's warm board, about 300 ms with the CLI's own start.
- Not measured: a board just up after a reboot or a sleep. Restarting the live board to measure it was not done on
  purpose. So that the 1 s cap is ever reached on a Mac is reasoned; this change makes a miss come through later
  instead of vanishing, whichever it is.

## Change
1. install/kosmos `away --hook`: two variables, set by the hook (variables, not flags, so a CLI that predates them
   ignores them, as KOSMOS_REPORT_MISSED already does). KOSMOS_AWAY_MISS_EXIT=1: exit 3 when the board did not
   answer (no answer, a 5xx, or for an agent a 4xx: a board just up may not list its pane yet; review 7). For the
   person's own session (no token) a 4xx stays an answer, so it exits 0. Unset, every miss still exits 0. KOSMOS_AWAY_AGAIN=1: ask as=hook without
   at=startup (the window this session's `started` closed) with a 3 s cap.
2. install/kosmos-report-hook.sh: at a startup whose `started` was recorded, a read the CLI says missed (exit 3) writes
   `<pane>.awaymissed`. At UserPromptSubmit, after any lost-report notice and before file notices, a marked pane asks
   again with KOSMOS_AWAY_AGAIN, AWAY_TRIES (2) times in all across prompts, and prints the answer as that prompt's
   additionalContext with the same sentence as #9601's Windows retry (that PR is not merged yet). A 200 (with or without anything to say) ends
   it. A newer startup and a resume drop the mark; SessionEnd, /clear (the conversation after it never saw the greeting,
   and the resume path does not replay it), a compaction and a turn end keep it.
   Unlike the Windows hook, the working report here goes out detached, so the hook cannot wait for a prompt whose
   report the board took; the try count bounds the wait instead (at most 2 x 3 s on a board that stays down).

3. server.js /api/away: an as=hook ask without at=startup (a later ask of a missed startup read, here and in
   #9601) does not remind a wait the agent reported after this session's `started`: that wait is still on the board
   and is the session's own. The Windows startup's as=hook, asked right after its `started`, keeps its reminder.
   This covers #9601's retry too, which has no copy of it.

## Not changed
- A session with no tmux pane (an agent token only) is not marked and gets no retry: every such session shares the
  hook's "nopane" key, so one would answer another's mark. Its miss is lost with no sign, as before.
- The resume and /clear path (as=waithook): Ice Cream Kitty's #9602 (server.js, the waitOnly branch of /api/away; she
  confirmed nothing of hers is in the two install files). This branch's server.js hunk is in the non-waitOnly part, after
  the sessionsSinceWait limit; told her.
- tools/windows/kosmos-cli.js: the Windows hook does not use the CLI for this (#9601 is in the node hook).

## Tests
- cli.away-hookmiss-9605.test.js: a 200 exits 0 with or without JSON; a 503 and no board at all exit 3 only with
  KOSMOS_AWAY_MISS_EXIT, a 403 exits 0 (CONTROL: 0 without it); KOSMOS_AWAY_AGAIN asks as=hook without at=startup.
- report-hook-awayretry-9605.test.js (the real hook, a stand-in CLI): a miss then the retry at the next prompt, once;
  CONTROL an answered empty read is not retried; a second miss is asked once more, then never; a failed `started`
  leaves no mark; a newer startup and a resume drop the mark, SessionEnd, /clear, a compaction and a Stop keep it; a
  lost-report notice puts the retry off one prompt. Four mutants (no mark, no exit 3, resume keeps the mark, no try
  cap) each turn a test red.
- server.away-8634.test.js: a later as=hook does not remind a wait reported after `started` (CONTROL: the
  Windows case above it, a wait from before `started`, is reminded); it fails with the check removed.
- Existing: every test that reads install/kosmos-report-hook.sh or install/kosmos, and yarn test:pre-pr.

## Review 8 (the last under the cap): no blocker, no warning
- Fixed: the try count is read in base 10 (a damaged "08" stopped the hook at every prompt; measured on bash 3.2), a
  CLI test title now says what it asserts, and the late-board test answers at 4 s and asserts under 3.5 s (room for a
  slow runner, still red if the 1 s cap were lost).
- Accepted: after a /clear, a wait reported before `started` can be reminded twice (once by the /clear's own reminder,
  once by the retry); the retry keeps #9601's sentence word for word ("as of now", true for open work and the wait,
  not for arrivals after `started`, which were delivered live); any exit other than 3 counts as answered (a crashed
  CLI ends the retry rather than repeating a crash).
- Validation on f6d1c659e2 (12:42 to 12:46, normal priority): the 253 install/kosmos and report-hook readers, 3909
  tests, 0 fail. test:pre-pr 503 tests, 1 fail: the #3628 guard, because the --wait-only test checked the exit code
  in a ternary the guard does not read. Rewritten as `if (...) { reject(err); return; }`; the test and the guard pass.
- test:pre-pr on 8b00c17981 (12:55 to 12:57, normal priority): 503 tests, 0 fail (1 skipped); head unchanged.
  Left before the PR: rebase onto main after the 0.8.41 pin, re-run pre-pr and the readers if install/kosmos or the
  hook moved on main, then the proof (validation: focused) and the PR.
