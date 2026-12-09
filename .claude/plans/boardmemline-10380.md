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
