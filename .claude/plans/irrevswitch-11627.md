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
- **NOT in this slice: on by default.** The plan for slice 1 named it as the last step. It holds every Kosmos-launched
  Claude agent's `git push` to a default branch and `gh pr merge`, which is how this fleet's merge pool works, so turning
  it on for everyone is a decision for Splinter and Josh, not a commit. Left off; the switch makes it one click.

## Residuals

- A switch turned off does not release agents already running with the hook until they restart, the same as on.
- Other providers (Codex, Gemini and the rest) are not held; the hint says so.
