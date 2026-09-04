# Plan: OpenAI-only user must not see the global Claude-subscription warning (kosmos#2128)

## The bug (Josh live OpenAI-only test, 2026-09-04, via Splinter; CRITICAL)
With OpenAI connected and Claude not, "Kosmos cannot reach a Claude subscription
on this computer" shows on EVERY page. The whole app reads as broken for an
OpenAI-only user.

## Cause
`/api/status` sends `dependsOnClaude`; the renderConnection banner (#2096) shows
unless it is `=== false`. The server computed it as
`(known.length > 0) || agents.some(a => a.runner !== 'codex')`, where `known` =
`accounts.list()` (Claude accounts). #2096 added the `known` (configured-account)
term for safety. But Josh's dev machine has a real `~/.claude` account, so
`known.length > 0` is true and the banner reddens every page during his
OpenAI-only run - even though nothing on the machine depends on Claude.

## Fix (this is the #2096 rule reversal Josh's live test forces)
`dependsOnClaude` keys on the AGENTS, not on a configured account: it is true iff
some agent is not positively an OpenAI (codex) runner. Extracted to a pure,
exported helper `someAgentNeedsClaude(allAgents)`:
- no agents (fresh install) -> false (no banner)
- every agent codex (OpenAI-only, running) -> false
- a claude agent -> true (a real Claude failure is still warned)
- an UNKNOWN runner ('' / 'claude') -> true (never hide a real Claude failure)

`known` = accounts.list() is still used above by `accountOf` for the account rows;
it no longer forces this dependency. The renderConnection client is unchanged
(#2096 already suppresses on `dependsOnClaude === false`); the server just now
sends false for the OpenAI-only case.

## Tests
server.depends-on-claude-2096.test.js updated:
- the old "configured account -> true" test is reversed to "configured account +
  no agents -> false" (the #2126 rule);
- OpenAI-only -> false (unchanged);
- 4 new unit tests on `someAgentNeedsClaude` covering all four cases (the
  /api/status harness cannot seed live agents, so the AGENT term is pinned here).

## Scope
This PR is ONLY the global-gate finding (finding #2 of Josh's OpenAI-only cluster).
The siblings are separate: model-step Continue enablement (finding #1), agents-create
default provider (finding #3), model-picker-shows-Sonnet-on-OpenAI (finding #7,
overlaps #2097). Region boundary agreed with Splinter: I own PROVIDER-CONNECTED
gating; Angel owns TCC/permission (a11y) gating; Mona Lisa owns the name step.

## Weakest premise / verify
That "no agent needs Claude" is the right definition of "does not depend on Claude".
A user with a Claude account but no agents yet, whose Claude is broken, sees no
banner until they create a Claude agent - which is correct (nothing is blocked yet;
the create flow surfaces Claude issues at agent creation). 🔴 Needs live verify on a
real OpenAI-only machine (Josh or a fresh codex account) - flagged to Splinter.
