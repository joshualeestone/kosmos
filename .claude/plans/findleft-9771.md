# findleft-9771: review leftovers from #9761 (kosmos#9771)

Stacked on projcreate-9761 (kosmos#9761 piece 6); rebases onto main once #9761 merges.

## What changes
1. Windows quoting moved into the base (projfind-9761 780035df97) after review 1 found PowerShell ends a quote at a
   curly quote. Here: a suggested name starting with '-' loses its dashes, so it is not read as an option.
2. Only the shown candidates are fully read (lockfiles, agent files); the ranking uses the remote gitOf already read.
3. Line and paragraph separators (U+2028, U+2029) are treated like control characters in the find text and the note.
4. Claude history is not read through a projects folder linked to another computer, and a relative cwd is not
   resolved against the board's folder (now tested). The off-machine check runs before the Mac privacy check, which
   walks a link's target with lstat, and per history folder too (review 1).
5. The Mac CLI answers a name of only tabs or blanks with usage (exit 2), as Windows does.

## Kept on purpose
- The find route's empty-token ('') refusal has no test of its own. It needs two names holding tokens under one key
  (the #4792 twins), and the route shares agentTokenOnlyCaller with GET /api/find, where that case is tested. Its
  presence is pinned by the call-site count in server.agent-token-sender-570.test.js.

## Weakest premise
That a Windows agent runs the line in PowerShell or Git Bash. A cmd.exe user reads single quotes literally; cmd is
not the shell any supported agent uses here.

## Review ledger
- Round 1 (blind, default model): [BLOCKER] curly quotes end a PowerShell quote --> FIXED in the base. [WARNING] on a
  Mac the privacy check touched a /net target before the off-machine check --> FIXED, order swapped, and a per-folder
  link guarded too; a darwin test pins it (both mutants red). [NIT] a test half that could never hold --> removed.
  [NIT] `shown` shadowed the module function --> renamed `picked`.
- Round 2 (blind, sonnet): [WARNING] the remote-ranking control could pass on the name alone --> FIXED: the remote
  folder's repo name does not match and its path is longest, so only the remote tiebreak ranks it in (mutant red).
  [NIT] a posix name of only dashes is untested --> tested. [NIT] gitOf read twice per shown candidate: kept, harmless.
