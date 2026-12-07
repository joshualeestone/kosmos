# grokplugins-win-9933: a Windows Grok agent names the person's Claude plugins as off (kosmos#9933, the Windows half of #9897)

**Posture:** production

## Why

Splinter's ruling (12-04): a Kosmos Grok agent never gets the person's Claude Code plugins, no setting. Grok's compat
switches (`GROK_COMPAT_OFF`) do not cover plugins, and Grok has no switch that refuses them all, only a
`[plugins] disabled = [...]` list in a `config.toml`. The Mac half (#9897, pull request #9989, on main) added
`engine/grokplugins.js` and calls it from `bin/agent-supervisor.sh` before every Grok launch. Windows Grok agents run
per turn under `engine/win32codexsup.js`, whose env comes from `engine/win32keyed.js` `turnEnv`; nothing there did this.

## Change

1. `engine/win32keyed.js` `turnEnv`, Grok branch, after the #8348 hook write: when `deps.workdir` is given, read the
   Claude plugin names with the Mac's `grokplugins.claudePlugins` from the person's `~\.claude` and from the
   `CLAUDE_CONFIG_DIR` the agent was given (read before turnEnv deletes it; added to `CANON_READS` so any spelling is
   read), and write them with `grokplugins.ensureDisabled` into `<workdir>\.grok\config.toml`. The work folder, never
   the Grok home (a default-account agent's home is the person's own `~\.grok`), as on the Mac.
2. Best effort: unread settings files, skipped names and a list that cannot be written each go to stderr (the agent's
   log) in the Mac CLI's own words; the turn env is always returned; any throw is caught.
3. `engine/win32codexsup.js`: the one call passes `{ workdir: s.cwd || null }`. Gemini ignores it.
4. Seams: `deps.workdir` (not given: nothing written, so every existing caller and test is unchanged) and
   `deps.managed` (Claude Code's managed-settings files; the tests pass `[]`).

The card's sketch named `claudePluginNames`; the merged Mac module exports `claudePlugins` returning
`{ names, unread, skipped }`, which this follows.

## Not in this change, on purpose

- The three live checks on the card (where Grok for Windows reads Claude plugins, that it honours the work folder's
  `[plugins] disabled`, and one real agent) need an xAI sign-in and Grok installed on the Windows box: parked on Josh.
  Until they run, the Windows half rests on the Mac's measurements of the same Grok behaviour.
- `bin/agent-supervisor.sh` (the Mac) is untouched.

## Checks

- `engine/win32keyed.grokplugins-9933.test.js`, 7 tests: the list is written into the work folder; the given Claude
  folder is read and still dropped from the env; an existing config keeps its own lines and `\r\n` and is not rewritten
  when unchanged; nothing is written without a work folder or for Gemini (control); an unwritable list and an unreadable
  settings file each say why in the Mac's words; the supervisor call is pinned. Against main's code 6 of 7 fail (the
  seventh is itself the control).
- Existing: win32keyed (27), win32keyed.signedout-5948 (26), grokplugins (40), win32codexsup and its 7 sibling files,
  all green; policy tests green; once with an 8.3 TEMP.
