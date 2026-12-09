# changuard-10590: the token-only guard covers the chat plugin's folder of bot state

**Card:** kosmos#10590 (residual of kosmos#10565). The decision and its measurement are on the card (12-09 09:31).

**The gap:** a token-only agent's file tools and shell could write `~/.claude/channels/discord-<other>/` (that agent's
`.env` with its bot token, and `access.json`, its allowlist). The next launch of that agent reads both, so the writer
puts its own bot, or its own allowlist, into another agent's next start. #10574 covered Kosmos's own `agent-chat`
folder (the per-agent --settings copies), not the plugin's state folder.

**Change:**
- `engine/agentchat.js`: `channelsDir(home)` names the folder once; `ownStateDir` builds `discord-<name>` from it.
- `engine/setup-assistant.js`: `launchPathDirs` adds `channelsDir(home)` to `configDirs`, the list of folders the next
  start reads as instructions, which the guard denies whole in both layers (`denyWrite` and `Edit(<folder>/**)`),
  never scanned. Same treatment as the launchd jobs folder and #10574's folder.
- The whole `channels` folder, not the agent's own `discord-<name>`: the attack is on a folder that is not the
  writer's own, so a per-agent rule leaves it open.

**Tests:** `engine/launchpath-5516.test.js` (the W3b test, next to #10565's asserts): both rules are written for the
folder (made first, holding another agent's `discord-` folder), and that other agent's folder sits under a denied
folder. Removing the one guard line reds it, and the other-agent assert alone reds too (both measured); restored,
green. Every test
file that names setup-assistant, agentchat or guardTokenOnly (55 files): 1,386 pass, 0 fail.

**Which home:** the guard's `kosmosHome()` (`AGENT_WORKFORCE_HOME || os.homedir()`). The launch reads the folder from
`os.homedir()` inside the agent's launchd job, and that job sets `HOME` to `create.homeDir()`, the same expression
(engine/create.js:307 and :4454). So the two name one folder.

**Cost, said:** a token-only agent can no longer write its own chat state with its file tools or shell, and that
includes APPROVING a pairing: the plugin's `/discord:access` skill approves with the agent's own Write tool
(`access.json` and `approved/<id>`), and `/discord:configure` writes `.env` the same way; both are now refused. The
plugin server itself still records a pending request, because it runs outside the sandbox. So a token-only agent can
receive a pairing request but a person or an unrestricted agent approves it. Accepted: approving a new identity into a
bot is the kind of write this guard exists to keep from a restricted agent.

**Not covered:** a `discord-<name>` entry that is a LINK to a folder outside `channels` (config folders are denied,
never scanned, and the sandbox matches resolved paths); none exists today, and a token-only agent cannot make one
inside the denied folder. The chat plugin server itself is not sandboxed (measured on the card), so a token-only agent that can
make its own plugin write elsewhere is outside this guard. Windows: `launchPathDirs` returns nothing covered there
yet (named as not whole), as before.
