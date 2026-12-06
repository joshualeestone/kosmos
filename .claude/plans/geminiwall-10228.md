# geminiwall-10228: the keychain wall covers the Gemini CLI too (kosmos#10228, slice 2a)

Stacks on slice 1 (branch `keychainwall-10228`, PR 10236). Slice 1 gave a listed Codex or Grok agent a wall around the
person's Keychains folder and left out the two tools it believed need the keychain to sign in: Antigravity and the
Gemini CLI.

## What was measured first (2026-12-06, Gemini CLI 0.61.0, this computer's own `gemini`)

Kosmos never gives a Gemini agent a Google sign-in. It starts the tool with an API key in its environment
(`engine/geminiaccounts.js`, the supervisor's key injection). So the question was whether the tool, started that way,
needs the keychain at all.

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
  refusal test covers Antigravity (both names), Claude and Meta Muse.

Nothing changes for an agent that is not listed, and the setting is still off for everyone by default.

## Decisions

- **The wall under the real home, no home of its own for Gemini.** Rejected: giving Gemini its own home and keychain
  first, as Antigravity needs. Nothing measured says Gemini reads the keychain on Kosmos's path, and an own home
  breaks every reader that finds the store through the home folder.
- **Antigravity stays out.** It asks for the default keychain to sign in; that is slice 2b (own home, own keychain,
  the store's folder passed in), and its signed-in arm waits on the closed launcher.

## Weakest premise

That a headless turn with a made-up key shows what a real pane with a real key does. It shows the tool starts, reads
its settings and reaches the API from behind the wall. It does not show a whole answer, a tool call, or a long
session. What would change the call: a Gemini CLI that keeps or reads something in the keychain during a turn even
with a key in the environment; then a listed Gemini agent would fail mid-turn, and Gemini would go back out of the
list until it has a keychain of its own.

## Not measured, said now

- A real answer from Gemini behind the wall with a real key (it needs a turn on the person's key).
- A Gemini pane started by the supervisor on a real board, behind the wall.
- A person whose own Gemini CLI is set to a Google sign-in. Kosmos does not start Gemini that way.
- Whether the Gemini CLI sandboxes its own commands on the Mac; a sandbox cannot start inside a sandbox (slice 1's
  third cost), so such commands may be refused behind the wall.
- Windows and Linux: the wall is Mac only, unchanged.

## Validation

- `supervisor.keychainwall-10228.test.js`: 15 tests green. Four mutations, each red and each refused if its target
  is not found exactly once: the supervisor does not ask for Gemini; the Gemini launch line without the wall words;
  the engine does not cover Gemini; the engine covers Antigravity too.
- The files that pin launch lines: `supervisor.gemini-include-dirs-5812`, `engine/supervisor.pane-reach-1160`,
  `supervisor.provider-key-inject-3296`, `supervisor.agent-token-argv-4497`, `engine/create.test.js`: 299 green.
- The full suite through the queue before the pull request.
