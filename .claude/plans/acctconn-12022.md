# acctconn-12022: Connections lists the connectors in the person's Claude account

Card: kosmos#12022 (design comment issuecomment-8238676151). Owner: Renet Tilley.

## Why
A connector added on claude.ai or in the Claude app works in an agent's session, but the Connections tab never showed
it: no file Kosmos reads holds it (engine/roomconnections.js). `claude mcp list` is the one reader.

## What
- engine/acctconn.js: parse `claude mcp list` (`claude.ai <name>: <url> - <state>`), names and states only (a URL can
  carry a key); an unknown output shape is could-not-read, never none. One run per Claude account (accounts.list(),
  api-key accounts skipped), the default with CLAUDE_CONFIG_DIR removed (accounts.js decoy-config note), others with
  their folder; cwd is our own never-trusted folder under store.ROOT, so no stdio plugin server is started (measured).
  Saved to store.ROOT/acctconn.json with the time; one refresh at a time.
- server.js: GET /api/connections/account reads the saved list only; POST .../refresh runs it. Both behind
  crossSiteRead. A 30-minute tick refreshes when the list is older than 6 h, behind liveExecutionAllowed.
- web/index.html: "From your Claude account" box under "What your agents found": rows name + state, "Checked <ago>",
  one Refresh button. No actions, no explainer (absolute simplification).

## Measured
- Claude Code 2.1.358: in a project folder, mcp list printed `claude.ai Ramp ... Disabled for this project` and started
  the Discord plugin server; in an empty untrusted folder, Ramp read Connected and the plugin read "Not checked".

## Tests
- engine/acctconn-12022.test.js (parser on captured output, states, save/read, joins, real run env + cwd via a fake).
- server.acctconn-12022.test.js (GET runs nothing with a POST control, cross-site refused, page wiring).
- Mutations: env removal and cwd removed -> red; GET running refresh -> red.

## Review log
