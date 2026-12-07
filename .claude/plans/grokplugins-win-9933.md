# grokplugins-win-9933: a Windows Grok agent names the person's Claude plugins as off (kosmos#9933, the Windows half of #9897)

**Posture:** production

## Why

Splinter's ruling (12-04): a Kosmos Grok agent never gets the person's Claude Code plugins, no setting. Grok's compat
switches (`GROK_COMPAT_OFF`) do not cover plugins, and Grok has no switch that refuses them all, only a
`[plugins] disabled = [...]` list in a `config.toml`. The Mac half (#9897, pull request #9989, on main) added
`engine/grokplugins.js` and calls it from `bin/agent-supervisor.sh` before every Grok launch. Windows Grok agents run
one headless grok process per turn (`engine/win32keyed.js` `runKeyedTurn`, driven by `engine/win32codexsup.js`);
nothing there did this.

## Change (one file plus its test)

`engine/win32keyed.js`:
1. `namePluginsOff(workdir, { homeDir, managed })`: the Mac CLI's steps, in-process. Refuses a work folder that is
   not there; reads the plugin names with the Mac's `grokplugins.claudePlugins` from the person's `~\.claude` (and,
   as that function does, the work folder's `.claude` settings up the tree and the managed settings); writes them with
   `grokplugins.ensureDisabled` into `<workdir>\.grok\config.toml`. Returns the lines to say, in the Mac CLI's words.
   Never throws.
2. `runKeyedTurn`, for a Grok turn with a `cwd`: calls it BEFORE the grok process is spawned, at EVERY turn, and says
   each line once per supervisor (`SAID_PLUGINS`, the pattern #5812's left-out project folders use just above it).

Design decisions:
- **Per turn, not once per supervisor** (review round 1): every Windows turn is a new grok process, and a supervisor can
  live for days. The Mac writes before every launch for the same reason; once per supervisor would let a plugin enabled
  mid-run reach every later turn. Cost: one read of a few small files per turn, and no rewrite when unchanged.
- **Only `~\.claude`** (review round 1): `turnEnv` deletes `CLAUDE_CONFIG_DIR`, so `~\.claude` is the one Claude folder
  the grok child can see; and for a named Grok account `childEnv` sets `CLAUDE_CONFIG_DIR` to the Grok home itself, so
  reading it would treat Grok's own folder as a Claude folder. (The Mac passes its CLAUDE_CONFIG_DIRs because there the
  Grok pane inherits them; here it does not.)
- **The work folder, never the Grok home**: a default-account agent's home is the person's own `~\.grok`, as on the Mac.
- **Best effort**: a list that cannot be written costs the protection, never the turn.
- Seams on `runKeyedTurn`: `grokPlugins: false` skips it; `homeDir` and `managed` point the read at test folders. Not
  exported (reached through `runKeyedTurn`, so `engine.reachable` stays clean).

The card's sketch named `claudePluginNames`; the merged Mac module exports `claudePlugins` returning
`{ names, unread, skipped }`, which this follows. `engine/win32codexsup.js` is unchanged: it already passes the
agent's `cwd` to every turn.

## Not in this change, on purpose

- The three live checks on the card (where Grok for Windows reads Claude plugins, that it honours the work folder's
  `[plugins] disabled`, and one real agent) need an xAI sign-in and Grok installed on the Windows box: parked on Josh.
  Until they run, the Windows half rests on the Mac's measurements of the same Grok behaviour, and on the reasoned
  claim that Grok for Windows reads `%USERPROFILE%\.claude` (check 1 is what would show otherwise).
- `bin/agent-supervisor.sh` (the Mac) is untouched.
- The upward walk from the work folder (up to 64 levels, two reads each) is the Mac module's; on a work folder on a dead
  network drive it could slow a turn's start. Same as the Mac; not changed here.

## Checks

- `engine/win32keyed.grokplugins-9933.test.js`, 7 tests through `runKeyedTurn` with a spawn seam: the list is in place
  when grok is spawned; a plugin enabled between two turns is named at the next; a Grok-home `CLAUDE_CONFIG_DIR` is not
  read; an existing config keeps its lines and `\r\n` and is not rewritten when unchanged; controls (Gemini, the seam
  off, no work folder) write nothing; an unwritable list is said once and the turn still runs; a missing work folder and
  an unreadable settings file are said in the Mac's words. Against main's code 6 of 7 fail (the seventh is the control).
- Existing: win32keyed (27), win32keyed.signedout-5948 (26), grokplugins (40), win32codexsup and its 7 sibling files,
  all green; policy tests green (fixture-discipline, no-name-refs, engine.reachable, windows-tests-1777, separator
  guard, coupling audit, tmpscope-first); once with an 8.3 TEMP.
