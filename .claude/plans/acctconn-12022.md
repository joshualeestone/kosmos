# acctconn-12022: Connections lists the connectors in the person's Claude account

Card: kosmos#12022 (design comment issuecomment-8238676151). Owner: Renet Tilley.

## Why
A connector added on claude.ai or in the Claude app works in an agent's session, but the Connections tab never showed
it: no file Kosmos reads holds it (engine/roomconnections.js). `claude mcp list` is the one reader.

## What
- engine/acctconn.js: parse `claude mcp list` (`claude.ai <name>: <url> - <state>`), names and states only (a URL can
  carry a key); an unknown output shape is could-not-read, never none. One run per Claude account (accounts.list(),
  api-key accounts skipped), the default with CLAUDE_CONFIG_DIR removed (accounts.js decoy-config note; win32env helpers),
  others with their folder; cwd is a fresh folder under the system temp folder, removed after, and the run is refused
  when the account config marks it or any folder above it trusted (trust is inherited: measured). The real run only
  happens where claudesignout's mayRunForReal would allow it (not a test board, dry run or test runner).
  A run that ended in an error, or any `claude.ai` line we cannot read, is could-not-read.
  Saved to store.ROOT/acctconn.json with the time; one refresh at a time.
- server.js: GET /api/connections/account reads the saved list only; POST .../refresh runs it. Both behind
  crossSiteRead. A 30-minute tick refreshes when the list is older than 6 h, behind liveExecutionAllowed.
- web/index.html: "From your Claude account" box under "What your agents found": rows name + state, "Checked <ago>",
  one Refresh button. No actions, no explainer (absolute simplification).

## Measured
- Claude Code 2.1.358: a fresh empty folder UNDER the home folder (home trusted) started the Discord plugin (✔ Connected).
- Claude Code 2.1.358: in a project folder, mcp list printed `claude.ai Ramp ... Disabled for this project` and started
  the Discord plugin server; in an empty untrusted folder, Ramp read Connected and the plugin read "Not checked".

## Tests
- engine/acctconn-12022.test.js (parser on captured output, states, save/read, joins, real run env + cwd via a fake).
- server.acctconn-12022.test.js (GET runs nothing with a POST control, cross-site refused, page wiring).
- Mutations: env removal and cwd removed -> red; GET running refresh -> red.

## Review log
- R1 (opus, at bd2fbe09b6): 1 BLOCKER, 5 WARNING, 2 CONVENTION, 2 NIT.
  - BLOCKER run folder under home is trusted by inheritance: MEASURED true (Discord plugin started from ~/.cache/<new>).
    FIXED: fresh mkdtemp under os.tmpdir(), removed after; trustedAbove() refuses a trusted ancestor (unreadable config
    counts as trusted, a missing one not). Test with a control that the fake does start when nothing is trusted.
  - W parse skipped unreadable claude.ai lines (box could say None): FIXED, any such line -> ok:false; a no-URL line reads.
  - W run error ignored (timeout keeps partial stdout): FIXED, err -> ok:false.
  - W POST not gated on a test board: FIXED in runList via mayRunForReal (same as claudesignout); server test uses a
    setRunner seam and asserts a test board without it saves could-not-read.
  - W Windows env spelling: FIXED with win32env envDelete/envSet.
  - W HOME vs AGENT_WORKFORCE_HOME: closed by mayRunForReal, which requires both to be the real home.
  - C failed Refresh silent: FIXED, "Could not check" (browser check asserts it). C box before the first run shows a
    heading and Refresh only: kept on purpose, Refresh is the action and the value appears once pressed.
  - C cross-site test cannot tell which guard: the GET is guarded only by its own check; mutation (GET check removed) is
    red. The POST is also behind the global write guard, which is fine.
  - NIT temp file mode: FIXED (rm then flag wx). NIT 20 accounts x 60 s worst case: not taken (accounts are few).
  - Mutations: err ignored, trust check off, bad line skipped, gate off, GET cross-site off: each red; restored green.
