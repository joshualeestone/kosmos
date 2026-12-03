# findleft-9771: review leftovers from #9761 (kosmos#9771)

Stacked on projcreate-9761 (kosmos#9761 piece 6); rebases onto main once #9761 merges.

## What changes
1. Windows quoting moved into the base (projfind-9761 780035df97) after review 1 found PowerShell ends a quote at a
   curly quote. Here: a suggested name starting with '-' loses its dashes, so it is not read as an option.
2. Only the shown candidates are fully read (lockfiles, agent files); the ranking uses the remote gitOf already read.
3. Line and paragraph separators (U+2028, U+2029) are treated like control characters in the find text and the note.
4. Claude history is not read through a projects folder linked to another computer, and a relative cwd is not
   resolved against the board's folder (the base's isAbsolute guard, now tested). The off-machine check runs before the Mac privacy check, which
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
- Round 3 (blind, default model): [WARNING] on a Mac, gitOf and detect still ran the privacy check (an lstat of a
  link's target) before the other-computer check, the base's code (projectfolder.js) --> FIXED HERE, not in the base:
  okTo asks leadsOffMachine first, gitDir checks it before okTo, and an off-machine git folder is said as 'on another
  computer'. Decided to fix here rather than restart the base's validations a second time: it is a lookup toward a
  host, not code run, /net automount is off by default on macOS, and this branch lands right after the base. Both
  mutants red. [NIT] the leak check missed git --> covered. [NIT] the Linux /net test leans on its spy --> kept, the
  darwin tests are the real guard.
- Round 4 (blind, sonnet): [WARNING] configFile's commondir return still asked refuse before the off-machine check for
  the main repository's config --> FIXED with okTo on both paths; a darwin test with the real leadsProtected (now
  exported) goes red on the old line. [NIT] the create path said 'remote not read' for a git folder on another
  computer --> describe says 'git, on another computer'. [CONVENTION] the relative-cwd guard is the base's, only the
  test is new --> plan reworded.
- Round 5 (blind, default model): [BLOCKER] putting the off-machine walk first moved the hole: each of the two link
  walks lstats what only the other refuses (a .git linked into ~/Documents was lstat'ed; a link to /Volumes/NAS
  reached the server) --> FIXED by ONE walk, projectfolder.walkLink(p, stopAt), asking both questions of every
  component and every link text before its lstat; a refuse carries its spelling check as stopAt so projectfolder
  makes that one walk itself. leadsProtected, okTo, gitDir, configFile, the history read and detect all go
  through it. [WARNING] a config or commondir refused for another computer read as 'macOS asks about' --> FIXED,
  configFile and remoteOf carry offMachine to gitOf. [NIT] exists walked twice --> exists is a plain stat now,
  every caller has walked first. Mutants (no stopAt, stop after lstat, no per-component off, config off not said)
  each red. [NIT] a non-ASCII blank in the Mac CLI name gets the board's message instead: kept.
- Round 6 (blind, sonnet): [BLOCKER] the walk folded `sub/..` in a link's text as text, never asking whether sub is
  a link, so .git -> sub/.. with sub -> /net (or ~/Documents) was cleared and the OS then followed sub; placeOf had
  the same shape --> FIXED: resolveWalk walks the raw components of the path and of every link text, and a .. steps
  back only from the already-checked part; placeOf uses it. [WARNING] a loop of links was called another computer
  --> 'loop' is its own kind (refused, said as missing). [WARNING] a refuse with no stopAt is asked only after the
  off-machine walk --> leadsProtected is no longer exported; refuserFor is, and it carries stopAt. [NIT] create's
  offMachine wording untested --> tested. Mutants (fold link text, fold the path, loop as off) each red.
- Landing: the base (projfind-9761) still has the two-walk and the .. shapes. This branch is to merge right after
  the base and piece 6, as one set, not separately later.
- Round 7 (blind, default model): no BLOCKER. [WARNING] /.nofollow and /.resolve reach any folder under a spelling no
  protected prefix matches --> FIXED, refused at the root with /.vol (mutant red). [WARNING] Windows splitting was
  tested only through the dead rootAndParts --> rootAndParts removed; rawParts takes the path module and is tested
  with path.win32. [NIT] an NFD spelling of home --> isProtected compares NFC (mutant red). [NIT] a readlink failing
  after lstat cleared the path --> refused (mutant red). [NIT] Windows drive-relative and root-relative link texts
  --> drive-relative refused, root-relative read from the link's drive (untestable off Windows; reasoned).
  [CONVENTION] two stale comments --> removed. [NIT] dedup key vs read path for a dir spelled /a/l/.. : no caller
  passes such a spelling; kept. [NIT] detectForCreate's realpath before a walk: the base's, on a folder the person
  already chose; kept.
