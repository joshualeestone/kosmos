# grokplugins-9897: a Grok agent never gets the person's Claude Code plugins

Card: kosmos#9897. Ruling: Splinter, 2026-12-04 12:11 (no setting; a Kosmos Grok agent never gets them).

## The fault, measured

Grok loads every plugin the person has enabled for Claude Code: its commands and skills, and it starts the plugin's
server. The launcher's ten compat switches do not cover plugins. Closed run on grok 1.0.100 (network denied, scratch
home): 18 slash commands with the switches set, 16 once the three plugins were named under `[plugins] disabled`, in
the home's `config.toml` or in the work folder's `.grok/config.toml` alike.

## The change

- `engine/grokplugins.js` (new): reads the plugin names Claude Code knows (settings.json, settings.local.json and
  plugins/installed_plugins.json in each Claude folder given, plus the work folder's own .claude settings) and merges
  them into `<workdir>/.grok/config.toml` under `[plugins] disabled`, keeping whatever else is in that file.
- `bin/agent-supervisor.sh`: runs it before EVERY Grok launch, beside the report-hook write (#7976). Best effort: a
  failure never blocks the launch and is said in the agent's log.

## Calls I made

- **The work folder, not the Grok home.** A default-account agent's Grok home is the person's own ~/.grok; a list
  written there would change their own Grok. The work folder is the agent's. Measured to work (arm c). Weakest
  premise: that Grok keeps reading a project config without asking for trust; arm c ran headless.
- **Every known name, enabled or not.** A plugin switched off today can be switched on between two launches.
- **Names are only added, never removed.** A plugin the person later removes stays named; that costs nothing, since
  the agent is never to have it.
- **A form the editor does not handle (dotted key, inline table, two tables) is left alone and reported.** Guessing
  at someone's file is worse than saying so.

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

- `engine/grokplugins.test.js`: 19 (names, the merge on each file shape, refusals, the write).
- `supervisor.grokplugins-9897.test.js`: 8, running the shipped launcher with a fake tmux and a fake grok. With the
  launcher's call removed, 6 of the 8 fail (the two that pass are the controls for another runner and for no engine).
