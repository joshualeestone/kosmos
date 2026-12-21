# irrevswitch-11627: the Settings switch for the hold (kosmos#11627 slice 3)

## Finished looks like

In Settings > AI policies, a switch "Ask me before agents publish, send or pay", which reads the hold's own file
(engine/irreversiblehold-setting.js) and writes it. Off reads Off, on reads On, a file that cannot be read shows no
switch and says so (the engine treats it as on). Its words say what is asked and that only Claude agents are covered;
the exact list, and that anything else is not asked about, sits behind "Which actions?" (the card's point 4, in Baron's
wording from his design review).

## Decisions

- **Where:** AI policies, beside the rules every agent follows; it is a rule for every agent on this computer.
- **Route:** GET/PUT `/api/irreversible-hold-setting`, the auto-balance shape: the PUT takes only a screen (isViaScreen)
  and only true or false. After a save it rewrites the agents' shared settings file (agentpermission.ensureSettings),
  best effort, so the file matches at once.
- **When it takes effect:** at each agent's next start (Claude reads its hooks at start). The line after a change says so.
- **The default (Splinter's call, 2026-12-21 13:48, written on #11627 comment 7924430034; Josh can overturn it):** ON for a
  new install, OFF for every install that already existed, never the fleet. `settleDefault`, first thing in the board's
  start, writes the file once: an earlier-run file in the data root (ping.json, seen-version.json,
  agent-permission-settings.json) means an existing install, so off; none means a new one, so on. Every fleet board
  already has those files, so none of them changes. A file already there (the person's choice, or a damaged one) is
  never touched.
- **Condition 1, throwaway boards are off explicitly, and how it is asserted:** `AGENT_WORKFORCE_DRY_RUN=1` or
  `KOSMOS_IRREVERSIBLE_HOLD_DEFAULT=off` settles it off. tmpscope (required first by every test file, the #9104 lint)
  and lib-sandbox-home (required by every check that boots a board, tools.browser-checks-home-3675.test.js) set the
  variable; the Linux install workflow sets it and engine/linuxboard.js carries it (only the exact word off) into the
  board's and the nightly unit; the load-profile board sets it. engine/irreversiblehold-default-11627.test.js asserts
  each of those, and server.irreversible-hold-fresh-11627.test.js starts a real board on a fresh root without it and
  reads ON (which also proves nothing writes an earlier-run file before the decision).
- **Condition 2, the first hold names the switch:** one line under the buttons, "You can turn these questions off in
  Settings, under AI policies.", on the first hold this browser shows (remembered in localStorage), kept through that
  hold's repaints, not repeated.
- **Condition 3:** it goes in after 0.8.70 serves on staging (the merge pool's hold covers it; the PR says so).

## Residuals

- The first-hold line is per browser: a person on a second computer or a phone sees it once there too.
- A switch turned off does not release agents already running with the hook until they restart, the same as on.
- Other providers (Codex, Gemini and the rest) are not held; the hint says so.
