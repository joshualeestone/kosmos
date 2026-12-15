# winmkt-11131: `kosmos marketplace on|off|status` on Windows

Card: kosmos#11131. Splinter, 2026-12-14 18:20: #11117 turns the team marketplace on by default (#11111), Windows included, and the Windows CLI had no `marketplace` verb, so a Windows board had no way to turn it off. This merges before #11117.

## Change
`tools/windows/kosmos-cli.js`: `verbMarketplace`, as install/kosmos `cmd_marketplace` (kosmos#10403).
- `on` / `off`: PUT `/api/marketplace-setting` with `{on}`; `status`: GET it. Both with the board token and no agent token (`{ agent: false }`), as the Mac sends them.
- An agent may read it (`status`) but not change it: `on` and `off` refuse before anything is sent when the session has an agent token, with the Mac's sentence. The route's own refusal of an agent token is the boundary; this is the deterrent, as on the Mac. (The Mac also counts a tmux pane claim as an agent; Windows has no tmux, and the agent token is how a Windows agent session is known everywhere else in this file.)
- The answers and exits are the Mac's: on / off (0), a setting Kosmos cannot read (1), a refusal (1, with its reason or "it did not say why"), an older board (1), a usage error (2).
- A failure to reach the board goes through `ctx.unreachable`, as every Windows verb does.
- `USAGE.marketplace` (for `--help`) and the help line, in the Mac's words (`cli.help-lines-4785` holds them to one sentence).

## Tests
- `tools.windows-kosmos-cli-verbs-parity.test.js`: `marketplace` is no longer in `PERSON_ONLY_VERBS`, so the Mac and Windows verb lists must match; red on main's Windows CLI.
- `tools.windows-kosmos-cli-marketplace-11131.test.js`: each answer prints the Mac's sentence, read out of install/kosmos so the two cannot drift; the request method and body; no agent token sent; an agent refused on on/off with nothing sent, allowed on status; the usage at exit 2. Red on main (the verb is missing).

## Weakest premise
That a Windows agent session always carries `KOSMOS_AGENT_TOKEN`. The verb sends the board token only, so the board cannot tell an agent from the person here; the agent-token check before sending is the only thing that stops an agent, on Windows as on the Mac. An agent started with no token would not be stopped. That is the Mac's design, copied, not a new gap.
