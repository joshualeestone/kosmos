# kosmos#11627 slice 2: Allow once

Stacked on slice 1 (irrevhold-11627, PR #11634): the PreToolUse hold that refuses commands which publish, send or
pay while the setting is on. Slice 1 is off by default, so slice 2 changes nothing for anyone until that setting is
turned on.

## What finished looks like

When the hold refuses a command and the agent asks its person (`kosmos report needs_you`, as the refusal now tells it
to), the needs-you box on the agent's page says "<agent> wants to do something that can't be undone. It waits for your
yes.", with the exact command under **Details**, and two buttons. **Allow once** lets that exact command, for that agent
only, through the hold one time within 10 minutes. **Don't allow** grants nothing. Either way the agent is told the
answer in its conversation, and the line under the buttons says whether that message went.

## Pieces

1. `engine/irreversiblehold-grants.js` (new): `grant(agent, command)` writes a one-shot grant (10 minutes), one file
   per grant named by a hash of agent and command; `take(agent, command)` claims the file by renaming it first, so
   two hooks cannot both use one grant and no grant is lost to a read-and-write-back. Commands compare as typed (line
   endings made \n, the ends trimmed; nothing inside joined, since inside quotes a backslash-newline is literal). `noteHeld` / `heldFor` / `clearHeld`: the
   last command held for each agent, one file per hold (the newest is the one shown, and a delete removes only the file
   it read, so a newer hold is never lost to it), kept 30 minutes, for the board to show; an answer clears it.
   Everything is filed under the agent's store key, so the hook (which knows its token's name) and the board (which
   knows the session name) meet on the same files; the hook refuses when two names share one key.
2. `engine/kosmos-irreversible-hold.js`: on a held command, first ask for a grant (`deps.allowOnce`), then note the
   hold (`deps.onHeld`). The agent is the one the hook's own `KOSMOS_AGENT_TOKEN` resolves to
   (`sendertoken.resolveName`); no token, no match, or a key two names share means no agent, so no grant is used and
   nothing is noted. The refusal text now says to ask with `kosmos report needs_you`, quote the command, and run the same
   command again once allowed.
3. `server.js`: `POST /api/irreversible-allow` `{ agent, command }`, the board page's own request only
   (`fromBoardPageOwnFetch`: Sec-Fetch-Site same-origin and no agent token), like `/api/mac-notice/shown`. It grants
   only the command held for that agent now (409 otherwise, so a stale tab cannot allow an older one); with
   `answer: 'no'` it grants nothing and clears the held command. The thread route sends `heldCommand` while the agent
   asks.
4. `web/index.html`: `#d-qask-held` in the needs-you box: the label, Details with the whole command, Allow once,
   Don't allow, a status line, the calm question glyph; same capture-and-recheck as the imports and Codex buttons.

## Threat model, stated so it is not read as more

A mistaken agent, not a hostile one (as slice 1). Any process on this Mac can write the grant file, and an agent that
forges Sec-Fetch-Site can call the route. The guard stops an agent allowing its own command by an ordinary request or
by accident; it is not a lock against one setting out to get round the hold.

## Decisions

- **Shown only while the agent asks.** A held command alone does not open the box: the agent may have moved on, and a
  hazard box for half an hour after that is noise. Rejected: show on any held command in the last 30 minutes.
- **The command is under Details, not on the box** (Baron's UI review, by Josh's 10-07 ruling that people are not
  shown raw technical text, #5406). The agent's own question says what it wants in plain words. Rejected: the command
  always on screen (the reviewer's first call, since the agent's description could be wrong). Kept: the whole command
  is one click away, never cut short, and the page sends back exactly the command it holds, so what is allowed is what
  Details shows. What would change my mind: a person allowing something they would not have, had they seen it.
- **Both answers tell the agent** (Baron: a held request must not just sit).
- **One grant per press;** the button stays off after a success for that command.
- Weakest premise: that the token in the hook's environment names the agent. Claude Code passes the settings file's
  env to hook processes (agentpermission.js, measured on 2.1.293); `KOSMOS_AGENT_TOKEN` comes from the launch
  environment, which hooks inherit. Measured here with the real script and minted tokens, not on a live agent.

## Residuals

- No Windows or adopted-agent check: an agent launched without a token never gets Allow once (it fails toward held).
- The box is matched to a question by time, not by words: a reported question begun within 10 minutes after a hold
  gets it even if it is about something else (the command is under Details, one click away), and a question
  re-reported with the same words as one asked before the hold keeps its earlier start, so it gets no box (the agent
  can report again in new words, as the refusal asks it to quote the command).
- Next: a Settings switch (slice 3), then on by default.

### Residuals named in review round 3

- **A held command can carry a credential** (a `--token`, an `--otp`). It is kept on disk for at most 30 minutes
  (removed on the first read after that, or by an answer) and is served to the board page while the agent asks.
  Masking it would break the exact-text grant, so it is shown as is.
- **The grant is for the command text, not the folder.** A bare `git push` allowed once can be used once, within 10
  minutes, from another checkout by the same agent.
- **Two roster names with one store key share one held file on the board side.** The hook refuses such twins, so a
  grant filed under the shared key is never used; the board could still show one twin's command on the other's page.
- **The box shows only beside the question that came from the hold**: the question the board serves must be the one
  the agent itself reported (`kosmos report needs_you`, which the hold's refusal tells it to do), begun within 10
  minutes after the hold. A question read off the screen (a permission menu) never gets the box, even though such a
  wait has a start time of its own (#11534); a retry of the same held command keeps the first hold time.
- **No box in the setup guide's thread.** Its words are masked (#3769) and a held command cannot be (the grant is for
  the exact text), so Allow once is not offered there.
- **For a minute after an answer, the receipt ("You answered X.") is shown** even if the agent asks something new in
  that minute; a new hold replaces it at once.
- **Telling the agent is a second request from the page.** If the page closes between the answer and that message,
  the grant (or the refusal) stands and the agent is not told; while the page is open the line says so. Nothing on
  the server records a refusal: an agent that runs the command again is simply held again.
- **The route does not check that the agent is still asking**, only that the command is the one held now (30 minutes
  at most). The box itself shows only while it asks; a grant minted from a stale tab is still exact, one use and 10
  minutes.
- **A grant is spent when this hook lets the command through.** If a later gate (another hook, a permission menu)
  refuses it, the one use is gone and the agent is held again on its next try; the receipt says "Allowed once", not
  that it ran.
- **Don't allow also takes back a grant already given for the same command**, so a no is a no by construction.

