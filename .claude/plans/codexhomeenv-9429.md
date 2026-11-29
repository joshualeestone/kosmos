# codexhomeenv-9429: a board's CODEX_HOME is the person's Codex home too (kosmos#9429)

## Finished looks like
With CODEX_HOME set in the board's environment, making or switching a default-account Codex agent leaves
$CODEX_HOME/config.toml as it was off Windows, and a Kosmos-made account home is still written.

## Built on #9419 (PR #9426)
That change skips the person's default Codex home by path, but only one spelling of it: defaultAgentCodexHome()
(~/.codex or the AGENT_WORKFORCE_CODEX_HOME seam). openaiaccounts lists the default account's folder as
codexupdate.defaultHome(), which honours CODEX_HOME, so a switch passes $CODEX_HOME and it was still written.

## Change (engine/create.js)
personCodexHomeSkipped compares against both spellings: defaultAgentCodexHome() and codexHomeDir(). A board's
CODEX_HOME usually comes from the launch environment, so it is the person's (review 1: a board started from an agent's
own pane would carry a private home instead; skipping that write is harmless).

## Tests (engine/create.codex-wedge-2129b.test.js)
- The CONTROL that wrote into the engine CODEX_HOME on purpose keeps that assertion on Windows; elsewhere it now
  asserts nothing is written there. The home resolution itself stays pinned by the defaultAgentCodexHome arms.
- Review 1: off Windows the reworked CONTROL no longer tells "follows the flag" from "writes nothing"; the new arm's
  control (a Kosmos account home IS written) is what rules out "writes nothing".
- New arm: CODEX_HOME set, the default account's folder passed as a switch passes it: not written off Windows; a
  Kosmos account home (the control) is written, so the guard is not "write nothing".
- 19 trust-related test files: 844 tests, 0 failing. Mutation: dropping the codexHomeDir() spelling turns 2 red.

## Rejected
- Marking Kosmos's own account homes instead of the person's: the person's two spellings are the smaller, fixed set.

## Weakest premise
That a board's CODEX_HOME is never a Kosmos account home. Kosmos does not set it; a person who pointed it at one of
Kosmos's own account folders would have that folder skipped (harmless: the agent's trust is in its private home).
