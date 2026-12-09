# boardmemline-10380: the board's own size, said to the person when it is large

kosmos#10380, its third done-when line: "the daily report (or whatever the person sees about the computer's health)
says the board's size in words when it is large, with a threshold chosen by the builder." The other two (the status
answer and the hourly log line) were seen on the served 0.8.54 (card comments, 12-09).

## Finished looks like
On a board whose resident memory is 1 GiB or more, Settings, Computer, "Keeping agents running" shows one quiet line:
"Kosmos itself is using 1.4 GB of this computer's memory, more than it usually needs." Under that, nothing.

## Decisions
- **Where:** the "Keeping agents running" box, beside #set-heavy, in that line's form (no badge, toast or role=status).
  Rejected: the product-feedback daily report (engine/feedback.js), which agents write and send to Kosmos and which the
  person does not read for their computer's health; a banner over the page (#9543 moved the heavy-job box off the page
  because it covered what Josh was reading).
- **Threshold, 1024 MiB resident:** a fresh board is 110 to 140 MiB; the fleet's busiest board on 0.8.54 ran 391 to
  607 MiB over a day (#10381); the 0.8.51 board macOS called out of application memory held 5.4 GiB.
- **Source:** each status poll's boardMemory (#10380 slice 1), painted in tick() beside LAST_AT, so no new request.
  The size is the larger of rss and the macOS footprint (added in review 1, see below).
- **Words:** the fact only, and "more than it usually needs". No advice: "quit Kosmos and reopen" is not true on a Mac,
  where launchd keeps the board running, and the Restart Kosmos action belongs to the update flow.

**Weakest premise:** that a person will look in Settings. The line is passive. If the 5.4 GiB case returns, a person
may never open Settings, and only the hourly log and the status answer tell a builder. What would change my mind:
Josh asking for it on the main view, or a second report of macOS's memory warning.

## Checks
- render-heavy-9217 (as CI runs it, tools/browser-checks.sh): 46/46. The 8 new arms are large at desktop and phone, light
  and dark; the threshold both sides (1023 hidden, 1024 shown as 1.0 GB); and controls for the real small board and a
  board that does not say. On main's page the element does not exist, and every new arm requires it.
- The 523 web.* and browser-checks root tests: all pass. Surface gate: passes.

#### Iteration 1 (Opus, blind, whole branch)
- [IMPORTANT, taken] The line would have stayed silent in the incident the card is about. On 12-07 rss read 0.4 GiB while
  macOS's footprint was 5.4 GiB (compressed pages), and no number process.memoryUsage() gives can see that: the heap
  was about 260 MiB and the rest native. Fix: engine/selfmemory.js reads the process's physical footprint from
  /usr/bin/footprint -p <own pid> (measured on the fleet board: 474 MB, equal to top's MEM, 0.02 s; peak 1896 MB),
  at most once a minute, in the background, so read() never waits. It is null until the first answer, after a failed
  one, and off macOS. read() carries it, the hourly line adds it when known, and the page uses max(rss, footprint).
  New tests: the minute's cache, a failed read gives null (never stale), a throw is caught, the parser's units, and a
  real read on a Mac. A browser-check arm for the 12-07 shape (rss 410, footprint 5530: "5.4 GB").
  server.test.js: boardMemory left UNREAD_ON_PURPOSE (the page reads it now). engine.reachable lists the new seam.
- Checked and fine: MiB units and the 1023/1024 edge; bad values hide the line; no other board's size reaches it; the
  cost is one element per poll, textContent compared; sameBox is meaningful.

#### Iteration 2 (Sonnet, blind, whole branch)
- CLEAN. Checked: execFile is async, so read() never waits; one read in flight (busy cleared on every path, a sync throw
  caught); a hung tool is killed at 5 s and reads null; darwin only; at most one spawn a minute; pid is the board's own.
- parseFootprint matched the real tool's output (`phys_footprint: 483 MB`, not the `_peak` line); decimals and KB/MB/GB.
- [NIT, accepted] A comma-grouped number ("1,896 MB") reads null, so the page falls back to rss alone, which is how it
  behaved before this branch: it fails safe. The tool printed no commas here. Change it if a board's log ever shows a
  footprint missing where rss is large.
- [NIT, accepted] A failed footprint read is not logged; the hourly line simply leaves the footprint off, which says the
  same thing.
- Follow-on checks run: server.status-boardmemory-10380 and server.boardmemory-boot-10380 pass (the boot regex is
  unanchored at its end, so the new suffix keeps it green).

#### CI round (after the PR opened)
- [CI red, fixed] tools.node-platform-10135: the real-footprint test was skipped off a Mac, which passes on ubuntu by
  testing nothing. It now runs everywhere (a real number on a Mac, null and nothing started elsewhere), and the file is
  named in that guard's READ list. Both files pass locally (10 of 10 each, none skipped).
