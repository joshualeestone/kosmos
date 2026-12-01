# #9601: a restarted agent is told of the person's messages; inbox --since takes a clock time

From an agent's daily feedback (12-01): after a crash and reboot, a message from the person delivered about a minute
before the crash was not mentioned in the next session; the agent found it in `kosmos inbox` by hand, and
`kosmos inbox --since 08:00` was refused.

## Why the #9239 greeting did not say it (read on main 5972a865ba; details on the card)
- Only the person and the agent's own replies write the person's thread, so the message was the person's, and
  server.js unansweredOf counts it unless the agent wrote in the thread after it.
- On Windows a reboot is a task start, which mints a new session (#9057), so the greeting should have run.
- The Windows hook asks /api/away?as=hook at a startup with ONE 1000 ms budget for the proof and the fetch together,
  and drops a read that never finished with no sign. On a board just up after a reboot that route reads the long
  self-report history, the thread, the message log and every project's tasks.
- Reasoned, not measured on Windows: that the budget ran out. Measured: about 300 ms for `kosmos away` on a warm Mac
  board, CLI start included.

## Change
1. server.js: `inboxSince` reads a bare clock time (H:MM, HH:MM, HH:MM:SS) as today on this computer's clock
   (`inboxClockToday`); the route refuses one still ahead today, with a sentence naming the dated form. The Mac and
   Windows CLIs' usage and error lines name the new form. The #7155 test no longer lists 10:00 as refused.
2. engine/kosmos-report-hook.js (Windows): a startup away read the board never answered (`answered.ok` unset, a new
   optional field of takeAway) leaves `<key>.awaymissed` in the throttle folder; the next UserPromptSubmit, after a
   lost-report notice and before file notices, asks /api/away?as=hook once more with its own 3000 ms budget and prints
   it as that prompt's additionalContext, prefixed "Kosmos could not finish this at the start of this session, so it
   says it now." Once only; a newer startup clears an older mark.

## Not changed
- The resume path (as=waithook, the SessionStart resume block): Ice Cream Kitty's #9602, split agreed on both cards.
- awaydigest.openWorkText, contextText and server.js unansweredOf: unchanged in name, signature and wording.
- The Mac startup's own 1 s cap (install/kosmos `away --hook`, `-m 1`): the Mac asks before `started`, and its next
  prompt goes through the bash hook; noted on the card, not built here.
- "Unanswered" still means "no reply after it": a quick "on it" before a crash counts as answered. Noted, not changed.

## Tests
- server.inbox-clocktime-9601.test.js: bare clock time read as today (control: the same moment dated); ahead refused
  (control: 00:00 accepted); out-of-range refused. Fails with the ahead check removed.
- engine/kosmos-report-hook.awayretry-9601.test.js: miss then retry at the next prompt, once; CONTROL an answered empty
  read is not retried; a printed greeting is not repeated; a failed retry is not tried a third time; a newer startup
  forgets an older miss. Mutants (no mark; no `answered`) each fail 2 of 5.
- Existing: the 7155 server and CLI tests, every engine/kosmos-report-hook*.test.js, report-hook-away-8548,
  server.away-9049, tools.windows-kosmos-cli-away-8548, the tmpscope guard: 138 + 21 pass.
