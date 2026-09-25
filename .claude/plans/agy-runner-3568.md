# Plan: #3568 PR 1, an Antigravity (agy) launcher behind a flag

## Finished looks like
With AGENT_WORKFORCE_ANTIGRAVITY=1, creating an agent with provider 'antigravity' makes a launchd
job whose supervisor starts Google's `agy` in the agent's tmux pane with its documented
auto-approve flag, the agent's brief in AGENTS.md, no Claude trust or account written, and the
board able to type into the pane. With the flag off (the default), nothing changes: 'antigravity'
is refused as an unknown provider exactly as before, and no user-visible surface mentions it.

## Why
Splinter 2026-09-25 04:47: take #3568's next step that does not need Josh's sign-in, the runner
behind a flag, against agy's documented CLI. The research (on the card) recommends agy as the
only "sign in with your Google subscription" path that works for ordinary people today.

## Decided
- Provider id 'antigravity' (runner 'antigravity'): 'google' already means the Gemini CLI.
- Flag gates only the two ACCEPT points (createAgentInner, setProvider); every map below is
  inert without them.
- Launch: `agy --dangerously-skip-permissions [--model <m>]` (agy 1.2.10 --help). No default
  model: agy picks its own until somebody signed in can list them.
- Binary: env AGENT_WORKFORCE_ANTIGRAVITY_BIN, else ~/.local/bin/agy (agy's own installer path,
  under the AGENT_WORKFORCE_HOME seam, like Claude Code's).
- Refused for now: an account (the person signs in inside the pane; Kosmos never reads or reuses
  agy's stored sign-in, per Antigravity's terms), Windows (no launch path), installJob on win32.
- Board: an `agy` pane command counts as an agent session only in a Kosmos session (the literal
  name, like `codex`); an antigravity pane is excluded from the Anthropic observation arm so it
  can never record a false Claude-account reading; chat uses the codex/gemini/grok Enter gap.

## Changed
engine/runners.js (resolveBin), engine/create.js (maps, flag, binPaths, create/setProvider/
setModel/installJob/setAccount/trust arms), bin/agent-supervisor.sh (launch arm), engine/status.js
(runner normalisation, isAntigravityCommand, observation exclusion), engine/chat.js (names, Enter
gap), engine/register.js (repair keeps the runner). Tests: create (flag off/on, refusals, maps,
supervisor text, launch-line count 6 -> 7), runners (resolveBin), status (agy pane).

## Not in this PR
Status from agy's documented hooks (PR 2), a transcript/context reader, accounts, UI, a managed
install.

## Weakest premise
Nothing here has run signed in. The launch flags are from `agy --help`, not a live agent: a
first-run screen (folder trust, a sign-in prompt) could stop an agent at launch in ways only a
signed-in run shows. That is why it is behind a flag. The first signed-in run is the test.
