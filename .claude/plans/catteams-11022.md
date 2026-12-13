# kosmos#11022: `kosmos agent teams [<word>]`, a read-only list of the ready-made teams for an agent

Decision and reasoning: kosmos#11022 comment of 2026-12-13 (Ice Cream Kitty).

## What
- `engine/clilists.js`: `teamLines(teams, word)`, the lines both CLIs print. Teams under their heading (the
  catalogue's group, else Business or Personal by kind), modules under "Modules". Each row:
  `<key>  <label>  (<n> agents[, workflow included][, Kosmos+])`, then the blurb indented on its own line.
  A word narrows on key, label, heading or blurb; no match exits 1 with a line naming `kosmos agent teams`.
- `install/kosmos`: `agent teams [<word>]`: argument checks as `agent roles`, help line, the unknown-sub list,
  and the read: `GET /api/teams/seeded?modules=1` (-m 25, as roles: the board may download the catalogue).
  A JSON `{error}` answer (503: no catalogue held) is said in our words with its reason, exit 1.
- `tools/windows/kosmos-cli.js`: the same verb, through `ctx.call` with the agent's own token.
- `server.js`: `GET /api/teams/seeded` joins AGENT_TOKEN_ROUTES, with a WHO GAINS note (as GET /api/roles).

## Not in scope
- Which teams the board has already added: no record exists (see the card). Separate card if wanted.
- Team Concierge itself (#9738, April).

## Tests
- engine/clilists.test.js: teamLines rows, headings, modules last, word filter (hit, blurb hit, miss -> code 1),
  control characters in a label stay on one line, an empty list.
- A sh CLI test (stub board, as cli.marketplace-10403.test.js): the route and query asked, the lines printed,
  a 503 {error} said with its reason and exit 1, an option refused, a second word refused.
- Windows CLI: the same arms through tools/windows/kosmos-cli.js.
- The agent-token gate test: GET /api/teams/seeded admitted with only an agent token; HEAD and POST on the path not.

## Review round 1 (decided)
- A call carrying a valid agent token gets the catalogue's unforced refresh (its ten-minute gap holds even with no
  catalogue held); the person's call keeps teamseed.refresh, which forces a download when none is held. Without this,
  an agent running `kosmos agent teams` in a loop on an offline board made one download per call. Round 2 found the
  first version keyed this on "no board token", which the Mac CLI never is (it sends both), so it now keys on the agent
  token itself. Pinned by server.agent-teams-download-11022.test.js (agent token alone, both tokens; the board token
  alone is the control).
- The Mac CLI's not-running line for `agent teams` is its own ("it cannot list the teams").
- The board's reason is printed after "Could not list the teams: " (two of its sentences already begin "Kosmos").
- Left as is: the Mac prints that line on stdout and Windows on stderr, as each CLI's siblings do; a catalogue group
  literally named "Modules", "Business" or "Personal" would share that heading (none does).
- Round 3: the agent-token test reuses agentTokenOk (its 64-hex shape check comes before any store read). Not taken:
  the claim that the route ignores the marketplace switch; engine/catalogue.js applies it (readTeams leaves workflow
  teams out and modules() returns none while it is off). The route's own 500 sentence predates this branch and is left.
- Round 5: headings use the page's words ("Personal and family", "Other teams"); an agent's no-catalogue answer says
  it asks at most once in ten minutes instead of "try again"; the Windows token-only matrix carries `agent teams`;
  Windows CI's whole-file skip of the Mac CLI test is listed in ALL_SKIP_OK.
