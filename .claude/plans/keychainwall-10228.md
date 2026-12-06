# keychainwall-10228: the keychain wall, slice 1 (Codex and Grok)

Card: joshualeestone/kosmos#10228 (claimed:renettilley). Ruling by Splinter on the card, 2026-12-06 10:23 CST
(issuecomment-7460688821): no keychain-only fix; the wall is one part of a contained launch, built as a per-agent
setting that is OFF by default. This is slice 1 of that ruling.

## What it is

A provider tool Kosmos starts runs as the person and can run `/usr/bin/security`, which reads every login keychain
entry saved through that tool with no dialog (measured on the card: 324 of 404 entries on one Mac, every Claude
sign-in among them). An agent the person lists in `<store root>/agent-keychain-wall.json` is started inside a macOS
sandbox that refuses the account's Keychains folder. Slice 1 covers the two tools that do not keep their own
sign-in in the keychain: Codex and Grok.

## What changes

- `engine/keychainwall.js` (new): the list reader (`wallFor`, the token-only list's shape and failure rule), the
  sandbox profile, and `launchPrefix(name, runner)`, which returns the five words to put before the tool, or none
  and the reason.
- `bin/agent-supervisor.sh`: one block before the Codex branch asks the engine and fills `_KC_WALL`; the three Codex
  launch lines and the Grok launch line get `${_KC_WALL[@]+"${_KC_WALL[@]}"}` in front of the tool. A reason, when
  there is one, goes to the agent's log.
- `web/index.html`: one sentence in the Add a provider dialog (the ruling's step 4).
- `supervisor.keychainwall-10228.test.js` (new).

## Decisions

- **Where the setting lives: a list file beside agent-token-only.json, edited by hand.** There is no per-agent
  settings record for provider tools today, and no on/off control on the agent page (mapped before building). The
  token-only pilot (#4491) set the pattern: a file the person edits, read by the supervisor at every launch, so no
  launchd plist is rewritten and a change takes effect at the agent's next start. Rejected: a new profile field and
  a page control in this slice; it doubles the size for a setting whose costs are not yet measured on a real turn.
- **Fails toward off.** No file, a damaged file, no node, no engine, no sandbox-exec, off the Mac: the launch is
  today's. When the agent IS listed and the wall cannot be built, the log says so.
- **The folder is the account's real one** (`os.userInfo().homedir`), not `$HOME`: a test board's HOME is a
  scratch folder and the keychain that matters belongs to the account.
- **The profile takes the folder as a parameter**, as `engine/pdfpages.js` does, never spliced into the text.

## Measured (2026-12-06, macOS 27.0.1)

| what | result |
|---|---|
| OFF: launch built by this branch against main's, Codex and Grok | identical, 39 and 61 words |
| ON: the launch | the same words plus the five wall words, before the tool |
| ON: login keychain named by its path, through the built wall | 0 bytes |
| ON: default lookup | 0 bytes |
| control, same run, no wall | 13 bytes |
| inside the wall: ls, a local git log, a file write, an https request, a Playwright headless browser | all work |
| inside the wall: git over https to a private repo (password from the keychain) | FAILS |
| inside the wall: starting another sandbox | refused ("sandbox_apply: Operation not permitted") |
| inside the wall: asking the tmux server to do the read (`tmux run-shell`) | reads 13 bytes |

Ten mutations of the new code: nine red, one green and equivalent (widening the supervisor's `case` to gemini
changes nothing, because the engine refuses every runner but Codex and Grok and the Gemini launch line has no
splice).

## What it does not do, said here so nobody claims more

- It does not stop a process that gets a helper outside the wall to do the read (the tmux row above). A wall that
  stops that is a deny-by-default profile, which is the contained launch's later slices.
- It is not measured on a real Codex or Grok turn. Grok's binary carries its own sandbox use; if Grok sandboxes the
  commands it runs, they will be refused inside this wall. That needs one real turn of a listed agent to learn, and
  is the first thing to measure after merge. The setting is off by default for exactly this reason.
- Antigravity and the Gemini CLI are not covered: they sign in through the keychain. Slice 2.
- Windows and Linux: no wall; a listed agent starts as before and its log says so.

## Weakest premise

That a wall with a known way round it (a helper outside) is worth shipping. It is, as the ruling says, a wall
against a tool's own habits and an agent's ordinary commands; the code comment and this plan say what it is not.

## Validation

- `node --test supervisor.keychainwall-10228.test.js` (9 tests)
- the launch tests it sits beside: engine/create.test.js, engine/codex-docbytes-4477.test.js,
  supervisor.grokplugins-9897, supervisor.codexhook-5812, supervisor.grokhook-7976
- browser-check gate and surface gate on the committed branch
- the full suite through the queue
