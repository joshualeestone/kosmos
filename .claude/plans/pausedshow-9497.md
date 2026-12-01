# pausedshow-9497: a resting project's stale summaries do not read as neglect (kosmos#9497)

**Done means:** `kosmos project show` on a project that is paused, archived, or whose every unfinished task is on hold or built and waiting, says so beside each member's stale running summary ("no update expected for this project, since the project is paused (last one FILE, 2 days ago)") instead of "older than the 4-hour rhythm". A project with open work reads as before.

**The change (engine/projectview.js, the renderer both CLIs use):** the reason is `activity.expected`, the one `activityOf` (#8996) already works out for the Last activity line, so the two lines cannot disagree. The summary's state stays `stale`: only the words change. The measured facts stay (work reported since, idle since, rate limited).

**Decided**
- A member working now keeps its whole line and gets the reason added: a summary belongs to the agent, not the project, and the agent may be overdue for work elsewhere.
- Built-and-waiting counts with on hold, as it does in #8996.
- A test project and the starter project are left as they were.
- "Paused since DATE" from the card's example is not said: the store keeps no pause time, and a date would need a new stored field. The reason is what tells a pause from neglect.

**Not changed:** engine/summarydue-nudge.js (the line typed to an agent) works per agent, not per project. engine/roles.js tells a PM a stale summary is a finding to raise; that stays true, and the resting line no longer reads as one.

**Weakest premise:** that a member not working now, in a resting project, owes nothing here even when it worked past the rhythm since its summary. The hours are still printed for a reader who thinks otherwise.
