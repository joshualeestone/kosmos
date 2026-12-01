# samplehold-8954: a sample hold so the simulator can show both ways Make an agent goes (kosmos#8954)

**Done means:** the card's done-when, "verified in the simulator (KosmosUITests) with a screenshot per screen". The logic is on main (NewAgentPicker.emptyStateGoesNative, PR #8984). What was missing: the sample board has no computer, so in the simulator the empty Agents tab's tap always took the board path, and the native New Agent could not be shown.

**The change (Debug only):** KOSMOS_SAMPLE_FIRSTAGENT=native|board, with KOSMOS_SAMPLE_AGENTS=1.
- BoardClient's sample start empties the agent list, so the empty state shows.
- ContentView.firstAgentDecision answers from two sample bodies (GET /api/first-run, GET /api/accounts) through the real parsers and the real rule, after one second so the working dots can be shot. native: first-run done plus one connected Claude account. board: first-run not done, same account.
- makeFirstAgent's "connected" check counts the sample computer (firstAgentConnected), so the tap reaches the decision.
- NewAgentView treats the native hold as KOSMOS_SAMPLE_NEWAGENT=kind (its sample catalogue and accounts), so the sheet the tap opens draws.
- Release builds: every new branch is inside #if DEBUG.

**Test:** KosmosUITests/FirstAgentUITests, two arms. native: no board note, the tap opens "What would you like to create?". board: the note shows, the tap does not open it. Each arm asserts what the other must not show. Four screenshots attached.

**Weakest premise:** that answering the two reads with sample bodies shows what a real set-up computer shows. It does not cover the 5 s timeout or a failed read; those are logic-tested on main.
