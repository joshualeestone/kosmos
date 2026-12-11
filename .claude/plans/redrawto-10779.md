# The watch for new Claude Code screens: two readers, and a caller for its life check (#10779)

Asked for by Splinter (2026-12-11 11:00) before the job is installed.

1. **Who is told.** Messages go to PigeonPete's window, and to Splinter's when not answered within an hour. Answering is
   `node tools/claude-redraw.js --seen <id>`; each message names its own id, and the answer ends that message only. A
   first window that cannot be reached for an hour counts as not answered. Each message is passed on once. Both names
   stand in the script, so every `--install` writes the same ones into the job's plist; the installed plist is not read
   back.
2. **Who asks whether it lives.** `gap-alarm.js` (hourly, installed) calls `--check-alive`, only where this job is installed.
   Its answer never changes the gap alarm's own result.
3. **A quiet turn leaves a line in the log**, so a living job can be told from a dead one by eye.

Rejected: reading the answer out of the first reader's window or messages. It would guess; a command does not.

Weakest point: an agent that reads a message and forgets `--seen` sends it on to the second reader for nothing. That is the
cheap way round.

After merging, by hand: main checkout up to date, then `--install` for both jobs from there. The gap alarm runs from an older
checkout today and would not get this change otherwise.
