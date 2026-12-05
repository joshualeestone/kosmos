# grokplugins-9897: a Grok agent never gets the person's Claude Code plugins

Card: kosmos#9897. Ruling: Splinter, 2026-12-04 12:11 (no setting; a Kosmos Grok agent never gets them).

## The fault, measured

Grok loads every plugin the person has enabled for Claude Code: its commands and skills, and it starts the plugin's
server. The launcher's ten compat switches do not cover plugins. Closed run on grok 1.0.100 (network denied, scratch
home): 18 slash commands with the switches set, 16 once the three plugins were named under `[plugins] disabled`, in
the home's `config.toml` or in the work folder's `.grok/config.toml` alike.

## The change

- `engine/grokplugins.js` (new): reads the plugin names Claude Code knows (settings.json, settings.local.json and
  plugins/installed_plugins.json in each Claude folder given, the .claude settings of the work folder and of every
  folder above it, and the computer's managed settings) and puts the missing ones into `<workdir>/.grok/config.toml`
  under `[plugins] disabled`. Only the missing names are inserted, at one place; every other byte of the file stays.
  The file is read by a small TOML reader (comments, the four kinds of string, lists and inline tables to any depth,
  table headings), not line by line.
- `bin/agent-supervisor.sh`: runs it before EVERY Grok launch, beside the report-hook write (#7976). Best effort: a
  failure never blocks the launch and is said in the agent's log. It is given `~/.claude`, the supervisor's own
  CLAUDE_CONFIG_DIR, and the one the pane is given from the tmux server when the supervisor has none (#3417).

## Calls I made

- **The work folder, not the Grok home.** A default-account agent's Grok home is the person's own ~/.grok; a list
  written there would change their own Grok. The work folder is the agent's. Measured to work (arm c). Weakest
  premise: that Grok keeps reading a project config without asking for trust; arm c ran headless.
- **Every known name, enabled or not.** A plugin switched off today can be switched on between two launches.
- **Names are only added, never removed.** A plugin the person later removes stays named; that costs nothing, since
  the agent is never to have it.
- **A form the editor does not handle (dotted key, inline table, two tables, a list of tables, a file the reader
  cannot read) is left alone and reported.** Guessing at someone's file is worse than saying so.
- **A config file that is a link is refused**, and a work folder that is not there is not made.
- **A Claude settings file that is there and cannot be read is said in the agent's log**; the list is still written
  from the rest. A name TOML could not hold (a control character, half a surrogate pair) is left out and counted.

## What this does not do (Splinter's condition 2 and 3)

- **A list of names fails open.** Grok has no switch that refuses all outside plugins at once (its guide and its
  binary, 1.0.100). A plugin enabled for Claude after a launch is not named until the next launch. A test shows
  exactly that state, and another shows the next launch closing it.
- A plugin Grok finds by a route no Claude record names is not listed.
- Unseen, and still unseen: whether a named plugin's server is really not started (the closed run saw commands, and
  no server-start line in either arm); the eight import switches the launcher does not set (none of GROK_CODEX_*,
  neither *_SESSIONS_ENABLED); `disable_plugins` in pager.toml.
- Windows: `engine/win32keyed.js` launches Grok there and is not changed here. That goes to Homer as a handoff.

## Tests

- `engine/grokplugins.test.js`: 44 (names, the merge on each file shape, refusals, the write, and one for each
  finding of reviews 1 to 4 and 7).
- `supervisor.grokplugins-9897.test.js`: 10, running the shipped launcher with a fake tmux and a fake grok. With the
  launcher's call removed, 6 of the first 8 failed when I removed it (the two that passed are the controls for another
  runner and for no engine); not measured again with the two tests added in review 1.

## Review round 1 (blind): no blocker, four majors, all in what I wrote

- **`changed: false` while a name was missing.** The first editor compared counts of quoted strings on the list's
  lines, comments included: `disabled = ["a", "a"]` hid a missing name, and so did a name in a comment. Fails open,
  silently. Fixed: membership, over the strings the list holds.
- **A name already disabled was dropped** when a comment in the list held an apostrophe, and a commented-out name
  came back as disabled. Fixed by the reader; comments are kept where they were.
- **A file TOML rejects was written**: a nested list read as a table heading (a second `disabled` key), a `[plugins]`
  line inside a multi-line string, `[[plugins]]`. Fixed by the reader; `[[plugins]]` is refused.
- **The wrong Claude folder.** The pane is given the tmux server's CLAUDE_CONFIG_DIR when the supervisor has none,
  and the call did not pass it. Fixed; the fake tmux now answers `show-environment`, with a control that the pane
  was given the folder.
- Minors, fixed: an unreadable settings file was silent; settings above the work folder and managed settings were
  not read; a link was replaced by a file; a missing work folder was made; a comment after `[]` was lost and mixed
  line endings were rewritten.
- Minor, not fixed: read, merge and write take no lock, so two launches in one work folder at the same moment can
  lose one's names until the next launch. Each agent has its own work folder, and the write itself is whole.
- Weakest premise now: that my TOML reader agrees with Grok's on every file. Where it does not know a form it
  refuses, which leaves the file alone and says so in the log; a form it misreads without refusing is what a
  second round should look for.

## Review round 2 (blind): two blockers in the new reader, both fixed

- **A `[plugins.disabled]` table** got a `disabled = [...]` list written beside it: a file TOML rejects. The reader
  looked only for a key. Fixed: any heading under `plugins.disabled` is refused, with a control that another
  sub-table is fine.
- **Strings were decoded with JSON's reader**, which has no `\U`, no line-ending backslash and no multi-line rules,
  and fell back to the raw text. A heading or key spelled with an escape was missed (a second `[plugins]`), and a
  name in the list was compared wrongly. Fixed: TOML's own escapes, the leading line break of a multi-line string,
  up to two quotes before the closing three; an escape TOML does not have is refused.
- Minors and nits, fixed: a bare key over 256 characters; a `.grok` folder that is a link; one Claude folder given
  twice read twice; names that are not a list; a lone carriage return read as part of a value; and, found by
  rerunning the reviewer's probe on the fix, an emoji in a name was left out as "half a pair".
- Checked after the fix with the reviewer's own 95 inputs against Python's TOML parser: every output parses, keeps
  every key and old item, and holds the wanted names. Seven valid forms are refused (a dotted `plugins` key at the
  root, `plugins.disabled` as a table or a string, lists nested deeper than 64); each leaves the file alone and
  says so in the agent's log. About 1 MB inputs: 20 ms at most, none throws.
- Not read, stated: `managed-settings.d/` drop-ins and policy set by device management or the Windows registry.
- Not measured: that Grok's TOML reader agrees with this one.

## Review round 3 (blind): no blocker, one major, fixed

- **A byte that is not UTF-8, anywhere in the file, was rewritten** (one byte became three) when a name was added,
  with nothing in the log. So "every other byte stays" was false for such a file. Fixed: the file is read as bytes
  and refused unless it is UTF-8; a test compares the bytes, with a control for UTF-8 beyond ASCII.
- The reviewer's differential test: 9,000 generated documents that Python's TOML parser accepts (seeds 9897, 1,
  20261204), each merged and parsed again. 0 wrong. 145 refused, all forms this plan states as refused. The same
  checker on the commit before round 2's fix: 394 wrong on one seed, so it can fail.
- 37 hand-made inputs correct, among them a comment before the closing bracket (the names go before the comment).
- The CLI: no exception escaped in any case tried; each failure is exit 1 with one line. 50 MB took about 1 s.
- Minor, fixed: `plugins = 1` at the root now gives its own reason.
- Minor, not changed: the escapes `\e` and `\xHH`, which only TOML 1.1 has, are refused. If Grok's reader is 1.1 a
  file using them is left alone and the log says so.
- Nit, not changed: a settings key that starts with `@` and has no second one is taken whole as the name.

## Review round 4 (blind): nothing in the merge or the write; one hang at the edge, fixed

- **A named pipe where a Claude settings file belongs held the call forever**, and the launch with it, with nothing
  in the log. Fixed: only a plain file is opened; anything else is reported as unread. A test runs the read in a
  child with a time limit.
- **No time limit on the call**, not changed: a Claude home on a dead network mount would hold it, as it would hold
  the supervisor's own reads of the same folders and the `groksettings.js` call beside it. Weakest premise of that
  call: that nobody keeps a Claude home on such a mount. What would change my mind: one report of a held launch.
- Tests depended on the machine (its managed settings, and `.claude` settings above the temporary folder). Fixed:
  the unit tests pass no managed file, and both files take out whatever the machine itself contributes.
- A key with no name in it is now counted as left out.
- Measured by that round: 50 runs change nothing after the first (bytes, mode, inode, mtime); alternating name sets
  only grow the list; modes kept; no temporary file left; 25 to 31 ms a run; 2,000 more generated documents, 0
  wrong. A read-only config file in a writable folder is still replaced (its mode kept): the rename does not need
  the file's own write bit.

## Review round 5 (blind): the product clean; one fault in how the tests are wired, fixed

- **The launcher test would have reddened the Windows test job**: all ten of its tests skip there, and
  `tools/windows-tests.js` fails a file like that unless it is listed with why. Listed, beside its sibling.
- "What the agent already has in that file is kept" compared the whole file, so a name from the machine's own
  settings would have reddened it. It now checks the bytes that were there and the list.
- A settings file reached by two routes (a home that is also above the work folder) is said once.
- Not changed: an empty settings.local.json is said as "could not be read"; true, and the list is still written.
- Measured by that round: nine kinds of thing that are not a plain file (links to a pipe, a loop, a device, a
  socket) are each reported and none holds the call; 148 hand-written real-world config files (MCP tables, hooks
  with scripts holding `[plugins]` text, Cargo, Windows paths), all correct under Python's parser, none refused.

## Review round 6 (blind, on the repo's wiring) and the full validation: one red, the same one, fixed

- **`engine.reachable.test.js` red**: `claudePluginNames` was exported and, since review 1 moved the CLI to
  `claudePlugins`, named by nothing but tests. The reviewer found it by reading and the full run showed it the same
  minutes. Fixed: the wrapper and its export are gone; the tests take `.names` from `claudePlugins`.
- Read clean by that round: all three bundle builders ship `engine/*.js` by glob, and the launcher's engine folder
  is the one that holds `groksettings.js`; no other hand list needs the new files; no convention guard trips
  (raw writes, comment deferral, "this Mac", `sessionName:`); nothing in the new tests is macOS-only.
- Not checked by anyone: the unskipped unit tests on a real Windows runner. CI's Windows job is the first to say.

## Review round 7 (blind): converged

- **No blocker, no major, no minor.** Two nits, fixed: `ensureDisabled` counted the names it was given, not the
  ones it takes, and threw on names that are not a list (the CLI never passes that); a header comment said the
  supervisor passes every path.
- That round ran the reachability guard's own functions on a copy: no export is an orphan, and with the removed
  wrapper put back the guard names it. 2,000 more generated documents (a new seed): 0 wrong, 27 refused, all stated
  forms. The CLI on two scratch homes: the first run writes the list, the second changes no byte and no mtime, a
  name added to a home appears on the third.
- Over the seven rounds: 13,000 generated documents and about 300 hand-made ones against Python's TOML parser.

