# geminislice-10228: the keychain wall covers the Gemini CLI too (kosmos#10228, slice 2a)

Follows slice 1 (PR 10236, on main since 12-08 02:17Z; this branch is rebased onto it). Slice 1 gave a listed Codex or Grok agent a wall around the
person's Keychains folder and left out the two tools it believed need the keychain to sign in: Antigravity and the
Gemini CLI.

## What was measured first (2026-12-06, re-measured on Gemini CLI 0.72.0, this computer's own `gemini`)

Kosmos starts a Gemini agent with an API key in its environment when the person gave Kosmos one
(`engine/geminiaccounts.js`, the supervisor's key injection). It does not overwrite a sign-in type the person chose in
the tool's own settings (`engine/geminisettings.js`), so a Gemini agent can also be signed in another way. The question
was whether the tool, started with a key, needs the keychain at all.

One headless turn (`-p`, `--skip-trust`), under the real home folder, with a MADE-UP key so no turn could succeed:

| arm | result |
|---|---|
| outside the wall | started, read its settings, reached the API: 400 "API key not valid" |
| behind slice 1's wall (same profile, the account's Keychains folder) | the same, word for word apart from a time stamp |
| control: `ls` of the Keychains folder behind the wall | refused, "Operation not permitted" |
| control: the same `ls` outside | lists it |

So the wall is up in the second arm and the tool gets exactly as far as it does without it.

## What this builds

- `engine/keychainwall.js`: `gemini` joins the runners the wall covers. The refusal sentence for other runners now
  names all three. The file's header says what was measured and what was not.
- `bin/agent-supervisor.sh`: the supervisor asks the engine for Gemini agents too, and the Gemini launch line carries
  the wall words in front of the tool, as the Codex and Grok lines do.
- `supervisor.keychainwall-10228.test.js`: the OFF and ON arms run for Gemini as they do for Codex and Grok; the
  refusal test covers Antigravity, Claude and Meta Muse.

## Round 1 fixes (Angel, taking the slice over from Renet, 2026-12-06)

Renet's blind round 1 found the sentence "Kosmos never gives a Gemini agent a Google sign-in" false, and measured that
the tool does not start at all behind the wall when its own sandbox is on (exit code 71, "sandbox_apply: Operation not
permitted", `GEMINI_SANDBOX=sandbox-exec`). What changed:

- `keychainwall.geminiSandboxOn()`: whether the Gemini CLI's own sandbox is on, by the tool's own rule as read from the
  0.72.0 bundle (`getSandboxCommand`, `loadSandboxConfig`): `SANDBOX` set means off; then `GEMINI_SANDBOX` when set;
  else `tools.sandbox` in the tool's merged settings (system defaults, then the home the tool uses, `GEMINI_CLI_HOME`
  else `$HOME`, then the system file, objects merged key by key). Round 2 (review 1): the first version took the
  first file that named `tools.sandbox`, which reads a system object with no `enabled` as off when the merged value is on.
  `decide()` then leaves the wall off for that Gemini agent and the log says where the sandbox is on.
- The ON log line for a Gemini agent adds that a key or sign-in the Gemini CLI keeps in the keychain cannot be read.
- The header: the false sentence is gone; what the bundle shows about where Gemini keeps keys and connector sign-ins is
  said as read, not measured (its own key and Google sign-in: keychain; connector sign-ins: a file unless
  `GEMINI_FORCE_ENCRYPTED_FILE_STORAGE=true`). Round 1 said connector sign-ins are in the keychain; the bundle says
  that only holds with that variable set.
- Tests: two more (the sandboxed launch through the supervisor; the rule's table), the Gemini ON arm checks its log
  line, and "agy" is out of the refusal list (not a runner name). The supervisor runs point the tool's system settings
  file into the test's sandbox.

Nothing changes for an agent that is not listed, and the setting is still off for everyone by default.

## Decisions

- **Gemini with its own sandbox on starts without the wall, and says so.** Rejected: refusing to start it (a wall that
  cannot be built never stops an agent, the rule slice 1 set); and refusing only `sandbox-exec` (a `docker` sandbox was
  not measured, and Docker's own sign-in helper on the Mac uses the keychain, so it is likely to break too; leaving the
  wall off is the side that keeps the agent working, and the log says it).
- **Not refusing the wall for every Gemini agent signed in some other way.** The engine cannot tell whether a key
  reaches the agent, so it cannot single out the agents that would break; the ON log line says what is lost instead.

- **The wall under the real home, no home of its own for Gemini.** Rejected: giving Gemini its own home and keychain
  first, as Antigravity needs. Nothing measured says Gemini reads the keychain on Kosmos's path, and an own home
  breaks every reader that finds the store through the home folder.
- **Antigravity stays out.** It asks for the default keychain to sign in; that is slice 2b (own home, own keychain,
  the store's folder passed in), and its signed-in arm waits on the closed launcher.

## Weakest premise

For the round 1 fixes: that the supervisor's own environment holds the `GEMINI_SANDBOX` the pane will see. The pane
also takes the tmux server's environment, so a variable set only there is missed, and so are a project's own
`.gemini/settings.json` and the `.env` files the tool loads; then the agent fails to start, as before this fix.

For the slice as Renet built it:

That a headless turn with a made-up key shows what a real pane with a real key does. It shows the tool starts, reads
its settings and reaches the API from behind the wall. It does not show a whole answer, a tool call, or a long
session. What would change the call: a Gemini CLI that keeps or reads something in the keychain during a turn even
with a key in the environment; then a listed Gemini agent would fail mid-turn, and Gemini would go back out of the
list until it has a keychain of its own.

## Round 3 (review 2 and 3)

- Old flat settings (a top-level `"sandbox"`): checked in the installed 0.72.0 bundle, `loadSandboxConfig` reads only
  `argv.sandbox ?? settings.tools?.sandbox`, and no mapping from the old shape was found, so nothing more is read.
  Kosmos passes no `--sandbox` to the Gemini CLI.
- The same function confirms the object rule: `enabled ? command ?? true : false`.
- Comments: the claim that "on" means sandbox-exec was removed (a docker sandbox also counts as on), and the header's
  exit code 71 is scoped to the sandbox-exec arm, the only one measured.

## Not measured, said now

- A real answer from Gemini behind the wall with a real key (it needs a turn on the person's key).
- A Gemini pane started by the supervisor on a real board, behind the wall.
- A Gemini agent whose tool is set (in its own settings) to a Google sign-in, behind the wall.
- A Gemini CLI sandbox switched on only in a project's own settings or in an `.env` file (not read; see the weakest
  premise).
- A `docker` Gemini sandbox behind the wall (the wall is left off for it, unmeasured either way).
- Windows and Linux: the wall is Mac only, unchanged.

## Validation

- `supervisor.keychainwall-10228.test.js`: 19 tests green (17 before the round 1 fixes). A fifth mutation: with the
  Gemini sandbox check taken out of `decide()`, the two tests that cover it go red. Four mutations, each red and each refused if its target
  is not found exactly once: the supervisor does not ask for Gemini; the Gemini launch line without the wall words;
  the engine does not cover Gemini; the engine covers Antigravity too.
- The files that pin launch lines: `supervisor.gemini-include-dirs-5812`, `engine/supervisor.pane-reach-1160`,
  `supervisor.provider-key-inject-3296`, `supervisor.agent-token-argv-4497`, `engine/create.test.js`: 299 green.
- The full suite through the queue before the pull request.
