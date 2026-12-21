# kosmos#11627 slice 2: Allow once

Stacked on slice 1 (irrevhold-11627, PR #11634): the PreToolUse hold that refuses commands which publish, send or
pay while the setting is on. Slice 1 is off by default, so slice 2 changes nothing for anyone until that setting is
turned on.

## What finished looks like

When the hold refuses a command and the agent asks its person (`kosmos report needs_you`, as the refusal now tells it
to), the needs-you box on the agent's page shows the exact command with an **Allow once** button. Pressing it lets that
exact command, for that agent only, through the hold one time within 10 minutes. Nothing else changes.

## Pieces

1. `engine/irreversiblehold-grants.js` (new): `grant(agent, command)` writes a one-shot grant (10 minutes);
   `take(agent, command)` uses one up; commands compare after joining `\`-newline and collapsing spaces.
   `noteHeld` / `heldFor`: the last command held for each agent, kept 30 minutes, for the board to show.
2. `engine/kosmos-irreversible-hold.js`: on a held command, first ask for a grant (`deps.allowOnce`), then note the
   hold (`deps.onHeld`). The agent is the one the hook's own `KOSMOS_AGENT_TOKEN` resolves to
   (`sendertoken.resolveName`); no token, no match, or a key two names share means no agent, so no grant is used and
   nothing is noted. The refusal text now says to ask with `kosmos report needs_you`, quote the command, and run the same
   command again once allowed.
3. `server.js`: `POST /api/irreversible-allow` `{ agent, command }`, the board page's own request only
   (`fromBoardPageOwnFetch`: Sec-Fetch-Site same-origin and no agent token), like `/api/mac-notice/shown`. The
   thread route sends `heldCommand` while the agent asks.
4. `web/index.html`: `#d-qask-held` in the needs-you box: the label, the command in `<code>`, Allow once, a status
   line; same capture-and-recheck as the imports and Codex buttons.

## Threat model, stated so it is not read as more

A mistaken agent, not a hostile one (as slice 1). Any process on this Mac can write the grant file, and an agent that
forges Sec-Fetch-Site can call the route. The guard stops an agent allowing its own command by an ordinary request or
by accident; it is not a lock against one setting out to get round the hold.

## Decisions

- **Shown only while the agent asks.** A held command alone does not open the box: the agent may have moved on, and a
  hazard box for half an hour after that is noise. Rejected: show on any held command in the last 30 minutes.
- **The board sends back the command it showed**, not an id, so the person allows exactly the words on screen.
- **One grant per press;** the button stays off after a success for that command.
- Weakest premise: that the token in the hook's environment names the agent. Claude Code passes the settings file's
  env to hook processes (agentpermission.js, measured on 2.1.293); `KOSMOS_AGENT_TOKEN` comes from the launch
  environment, which hooks inherit. Measured here with the real script and minted tokens, not on a live agent.

## Residuals

- No Windows or adopted-agent check: an agent launched without a token never gets Allow once (it fails toward held).
- The thread route's `heldCommand` arm is not exercised by a server test (it needs a card in needs_you); the page half
  is pinned by the browser check, the store and hook by unit tests.
- Next: a Settings switch (slice 3), then on by default.
