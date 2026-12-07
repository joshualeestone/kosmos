# grokplugins-win-9933: a Windows Grok agent names the person's Claude plugins as off (kosmos#9933, the Windows half of #9897)

**Posture:** production

## Why

Splinter's ruling (12-04): a Kosmos Grok agent never gets the person's Claude Code plugins, no setting. Grok's compat
switches (`GROK_COMPAT_OFF`) do not cover plugins, and Grok has no switch that refuses them all, only a
`[plugins] disabled = [...]` list in a `config.toml`. The Mac half (#9897, pull request #9989, on main) added
`engine/grokplugins.js` and calls it from `bin/agent-supervisor.sh` before every Grok launch. Windows Grok agents run
one headless grok process per turn, driven by `engine/win32codexsup.js`; nothing there did this.

## Change

`engine/win32keyed.js` (exported for the supervisor, `runKeyedTurn` itself unchanged):
1. `grokPluginsStep({ cwd, homeDir, managed, workdirAnswerMs })`, never rejects:
   - no `cwd`: says "no work folder given" (the Mac CLI's words), never silent;
   - asks the work folder with an ASYNC stat bounded at 3 s (`folderAnswers`) before any synchronous read: on the Mac
     this step is its own node process, so a dead network drive costs one launch; here it would stall the whole
     supervisor's event loop. Not answering in time: says so, and the turn goes ahead without the list. While one stat
     is still out for a folder, no second is started (`STAT_OUT`): a stat that never answers holds one of libuv's four
     threads, so a folder that stays dead cannot use them all up. The timer is unref'd;
   - otherwise `namePluginsOff`: the Mac CLI's steps in-process (the Mac's `grokplugins.claudePlugins` from the
     person's `.claude` folders, then `grokplugins.ensureDisabled` into `<workdir>\.grok\config.toml`). The folders
     (`claudeHomesOf`): `os.homedir()` (USERPROFILE) AND the turn env's own `HOME` when it differs (round 5): which one
     the grok child calls `~` is live check 1, not yet run, and naming a plugin Grok would not have loaded costs
     nothing. Each `.claude` is asked first with the same bounded async stat (round 6: HOME can be a mapped network
     share); one that does not answer is left out and said, never read synchronously; one that is not there is kept;
   - a work folder path that is a file is said as "not a folder" (round 6);
   - **never a Grok home** (round 7): when the work folder's `.grok` IS the turn's `GROK_HOME` or the person's own
     `~\.grok` (a work folder that is the person's home folder), nothing is read or written and that is said
     (`isAGrokHome`, case-insensitive on Windows). Before this, the "work folder, never the Grok home" rule was only
     a comment;
   - the `.claude` folders are asked together (`Promise.all`), so the wait is one bound for them, not one per folder,
     and a `HOME` in Git Bash's MSYS form (`/c/Users/x`) is read as `C:\Users\x` on Windows (round 7);
   - says each line once PER WORK FOLDER (`SAID_PLUGINS`, a Map, round 5: one process serving two agents never hides
     one agent's line behind the other's), and forgets a line once its cause is gone: only a turn that read the Claude
     settings can tell, and then every earlier line not said now is forgotten (`namePluginsOff` reports whether it read
     them, round 4). So a cause that comes back is said again and the log never reads as protected while it is not.

`engine/win32codexsup.js`: the step runs in the supervisor's PRE-TURN CHAIN for Grok (beside Codex's and Muse's swap
waits), before EVERY turn. So the chain's existing `!running` check also covers a stop that lands while the step runs
(it can wait about 6 s at most: one bounded stat for the work folder, then one for the `.claude` folders asked
together): no grok is spawned for an agent that was stopped. Seams: `grokPluginsStep` (a function, or
false), and `grokPluginsDeps` ({ homeDir, managed, workdirAnswerMs }: the REAL step on test folders). Otherwise, in a
test run (`live-execution.inTestRun`, as `swapWait` and `installCodexHook` beside it) no step runs, so a suite that
drives this loop without the seam never reads a real `~\.claude` or writes into a fixture cwd (round 4). Every existing
supervisor test is unchanged.

Design decisions, with the review round that settled each:
- **Per turn, not once per supervisor** (round 1): every Windows turn is a new grok process, and a supervisor can live
  for days. The Mac writes before every launch for the same reason.
- **Only `~\.claude`** (round 1): `turnEnv` deletes `CLAUDE_CONFIG_DIR`, so `~\.claude` is the one Claude folder the
  grok child can see; for a named Grok account `childEnv` sets `CLAUDE_CONFIG_DIR` to the Grok home itself.
- **Async, bounded first look at the work folder** (round 2) and **one stat out per folder** (round 3).
- **In the supervisor's chain, not inside `runKeyedTurn`** (round 3): inside the turn function, a stop during the step
  found no child to kill and grok was spawned anyway.
- **The work folder, never the Grok home**: a default-account agent's home is the person's own `~\.grok`.
- **Best effort**: a list that cannot be made costs the protection, never the turn.

The card's sketch named `claudePluginNames`; the merged Mac module exports `claudePlugins` returning
`{ names, unread, skipped }`, which this follows.

## Not in this change, on purpose

- The three live checks on the card (where Grok for Windows reads Claude plugins, that it honours the work folder's
  `[plugins] disabled`, and one real agent) need an xAI sign-in and Grok installed on the Windows box: parked on Josh.
  Until they run, the Windows half rests on the Mac's measurements of the same Grok behaviour, and on the reasoned
  claim that Grok for Windows reads `%USERPROFILE%\.claude` (check 1 is what would show otherwise).
- The upward walk from the work folder (up to 64 levels, two reads each) is the Mac module's and synchronous; it starts
  only after the work folder has answered the bounded async stat. A drive that answers once and then hangs mid-walk
  could still stall a turn's start: not covered, stated.
- Review round 8 (the last, by the fleet's 8-round rule) left one WARNING and five NITs, filed as a follow-up on
  kosmos#9933: `namePluginsOff` repeats the Mac CLI block's steps and wording instead of sharing one exported function
  with `engine/grokplugins.js` (fixing it touches the Mac's module and CLI, so it is its own change); said-once lines
  from turns that did not read the settings never clear each other; `winPath` takes a platform and can be tested on any
  host; `.claude` candidates are de-duplicated by exact string; `STAT_OUT` bounds stats per folder, not per process.
- The MSYS-form `HOME` conversion has no test: it applies only on a Windows host, and a test that branches on the
  platform must be listed for `engine/windows-tests-1777.test.js`; it is three lines, read rather than run here.
- `SAID_PLUGINS` (per work folder) and `STAT_OUT` live for the process and are not pruned. A Windows supervisor process
  serves one agent, so each holds one work folder's entries; a process serving many would grow them (round 6, a NIT).
- The managed-settings path for Windows (`C:\Program Files\ClaudeCode\managed-settings.json`) comes from the Mac
  module; whether current Claude Code for Windows reads it there is unverified (out of scope).
- `bin/agent-supervisor.sh` (the Mac) is untouched.

## Checks

- `engine/win32keyed.grokplugins-9933.test.js`, 17 tests, each passing alone too. The step: the list is written; a Grok
  home with Claude-shaped settings is not read (through the process env and the turn env); the turn env's HOME is read
  too; a HOME `.claude` that never answers is left out and said, with no synchronous read under it; a work folder whose
  `.grok` is a Grok home (the person's own, or the turn's `GROK_HOME`) is refused and said, with an ordinary folder as
  the control; a work folder path that is a file is said; two work folders with the same failure are each said; an existing config keeps its lines and `\r\n` and is not rewritten when unchanged; no / missing
  work folder is said; an unwritable list is said once, and again after a recovery; an unreadable settings file is said
  once, and again after a repair and a new break; a name left out as not writable likewise; a work folder whose stat
  never answers: no read, timers tick, one stat out at a time. The supervisor: the list is in place when each turn
  starts and a plugin enabled between turns is named at the next; the supervisor's own default step (through
  `grokPluginsDeps`) runs before the turn; a stop during the step means no turn; controls (a throwing step still runs
  the turn, a test run with no step or deps writes nothing, Gemini runs no step, `grokPluginsStep: false` writes
  nothing even with deps).
- Measured controls: against main's code 16 of 17 fail (the controls test passes, as it should); with the chain's
  `!running` check removed, the stop test fails; against the round-4 commit, the HOME and two-agents tests fail;
  against the round-5 commit, the dead-HOME and not-a-folder tests fail; against the round-6 commit, the Grok-home
  guard test fails. (An
  earlier commit message counts "8 of 8" for an earlier, smaller test file; this line is the current measurement.)
- Left, with reason: the first commit's subject (`grokplugins-win-9933: ...`) does not use the `<branch> -- <message>`
  form the later ones do (round 4, a NIT); it is not rewritten, since the branch is squashed on merge.
- Existing: win32keyed (27), win32keyed.signedout-5948 (26), grokplugins (40), geminidirs-5812 (24), win32codexsup and
  its 7 sibling files, all green, 3 runs of the new file in a row; policy tests green (fixture-discipline,
  no-name-refs, engine.reachable, windows-tests-1777, separator guard, coupling audit, tmpscope-first); once with an
  8.3 TEMP.
