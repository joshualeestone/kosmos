# projblock-9466: the "Your projects" section is brought current at board start

Card: kosmos#9466. On 0.8.37 the newest standing rule of the section was in 0 of 10 agents' files; a new agent has it.
`projects.syncAgent` runs only when an agent's own membership or tasks change, and the board-start pass refreshed every
other section but this one.

## Change
- engine/projects.js `refreshBlocks(roster)`: for each agent of ours on a project, `tellAgent(..., { refresh: true })`.
  Rewrites only a section already in the file; never adds one (a person may have taken it out) and never removes one (a
  projects file that reads empty must not strip it). Writes no `told` record. Reason recorded: WROTE_WHY.refreshed.
- A changed standing rule owes the re-read line (syncAgent's own rule); a project line alone does not, and is quiet (no
  stale triangle) unless something else is waiting or we cannot tell.
- server.js boot: calls it after the working rules, owes the re-reads, says failures, never fatal.

## Rejected
- `syncAgent` per agent at boot: it stores `told`, so a boot failure would turn a true "told" into "could not", and its
  recorded reason ("Kosmos put it on ...") would be false.
- Owing a re-read for any change: costs a turn per agent for text whose change is announced elsewhere.
- Adding a missing section: autoretell and Try again own that.

## Weakest premise
That the first start after this ships is an acceptable moment to owe one re-read line to every agent whose rules are old
(each once, when idle). The other sections already do so.

## Mutants (each red)
not-listed guard, older-format arm, a failed write refreshed in an older format, every write read as failed, heal in a
refresh, no heal in a membership write, no session passed, the rulesChanged input, quiet off, empty-store guard, the reason,
syncAgent in its place, owing on any change, CRLF not normalised, boot call removed, re-read owe removed, null roster; and,
on the shared rule (changeWaits): off write without it, a quiet write as waiting, UNKNOWN as quiet, rules ignored, no prior
as quiet, waiting ignored, any state as waiting.

## Review round 1 (sonnet)
- WARNING, taken (measured: both wiring mutants stayed green): the prior verdict's wiring has its own arms now.
- WARNING, taken (measured): a CRLF section owed a false re-read. rulesChangedIn reads the old block with its line ends
  normalised, which fixes syncAgent's use of it too.
- NIT, not taken: an agent with no instructions file is said on stderr each boot, as the sibling sweeps say it.

## Review round 2 (opus): three WARNINGs, all taken
- A second line-only refresh in one session was not quiet: an earlier quiet write is not waiting.
- An UNKNOWN prior was recorded quiet and could hide a person's edit: only CURRENT, TOLD, or an earlier quiet write is.
  The agent's own session is passed, as the board dates it.
- A refresh could write in a project whose membership write had failed, so the retry would find nothing new to announce
  while the record read "told it on its screen". A section not listing the agent's projects is left to the retry.
- NIT taken: a refresh writes the section only, never the colleagues heal.
- NIT not taken: a second board run from a worktree on the same data would write its own command path. The sibling
  sections' boot passes have the same property, and a test or throwaway board has its own data.

## Review round 3 (sonnet)
- WARNING, taken: an older-format block could still gain a project whose write failed. It is left alone while a project's
  last write for the agent is known to have failed.
- NIT taken: the test title says what it exercises.
- NITs not taken: a project the agent has left is dropped by a refresh (the file then matches the record); an agent not in
  the roster waits for a later start, as for the sibling sections.

## Review round 4 (opus)
- WARNING, taken (measured): after a quiet refresh, taking the agent off its last project was no longer quiet, against
  #6180. Both readers share one rule now (changeWaits), and the sequence is a test.
- NIT taken: a test title claimed a failed write it does not make.

## Review round 5 (sonnet): converged, NITs only
- Not taken: engine/handoff.js calls a quiet-written file STALE. It was edited since the start, which is what that line says
  (as it already is for #6180's write).
- Not taken: a later syncAgent stamps TOLD, so a refresh's triangle can clear before its re-read line lands. Every Kosmos
  write has this today, and the re-read stays owed.

## After round 5
- fixture-discipline refused a hand-built roster row in the test; the rows are real ones from the fake tmux now. All 24 mutants
  were run again on them, each red.

## Review round 6 (opus): two NITs, both taken (the run had not started)
- A record with no id read as "all listed", so a refresh could add a section: a section must already be there.
- A refresh after a write known to have failed is never quiet: what failed may be news to the agent.
- 26 mutants, each red.

## Boot cost, measured (2026-11-30 09:2x, load 8, 18 agents on 3 projects, 6 boots each, alternating)
Median spawn to banner: main 917 ms, this branch 997 ms, and 1494 ms on the one start that rewrites all 18 sections.
The first full validation (load up to 83) had 21 failures, all boards or commands too slow to start; those files pass
alone, 49 of 49 twice.

## Review round 7 (sonnet): NITs only
- Not taken: a CRLF section is rewritten with LF inside a CRLF file (syncAgent does the same); the stderr line each boot for an
  agent with no file; an old failed-write record delays an older-format refresh; rulesChangedIn runs before the write.
