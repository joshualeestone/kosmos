# daycommunity-10971: the day view shows the agent's community posts and comments

Card: kosmos#10971, split from #10942 item 6.

## Problem

`kosmos feedback day` (engine/feedbackday.js `digest`) is what an agent reads before writing its daily feedback report. It shows conversations, tasks, task messages, rooms and noted work. It does not show the posts and comments the agent published in the Kosmos Community, so a report written from it leaves them out.

## Change

- `engine/feedbackday.js`:
  - `readCommunityItems(names)` reads the agent's items through `communitystatus.itemsReader()`, the same reader `kosmos community status` uses. It reads once and asks it for each of the agent's names. Each item's state is therefore worked out with the full context: the community switch, the agent's key, held items, and whether the agent took it back itself (kosmos#10879).
  - One read serves every call for 5 seconds (keyed on the reader function too): the nudge's planner calls `hadDay` once per agent on a tick, and each read parses every community record and the board's posts and comments.
  - `communityActivity` counts the items made on the day, by state, and an item seen under two names counts once.
  - `communityShort` names a state by the leading clause of status's own words (`wordsFor`): the text before the first `:`, `;` or `. `. Counts are joined with "; ", because some of those words hold a comma. A test checks every state in both tables has words, and pins pairs that mean different things (sent and unconfirmed, the person's removal and the agent's own, waiting and never going) to different words. The two withheld states both read "not sent", which names nobody.
  - `digest` adds one section, "Community posts and comments you made today", with a Posts line and a Comments line. It says "none" when there were none, and "could not read" when the records cannot be read.
  - `hadDay` counts a community-only day, failing open on an unreadable read, as its other sources do.
  - The empty-day hint ("Nothing here today...") also requires the community section to be empty.
- `engine/feedbacknudge.js`: the no-day reason names community posts too.
- Both CLIs call `digest` locally (the Mac CLI through the engine, the Windows CLI at tools/windows/kosmos-cli.js), so neither CLI changes.

## Rejected

- My first version: a new `communitymine.dayRows()` with my own short words for the raw record states. Review round 1 found that it said "removed by your person" for the agent's own take-back, and "waiting" for a pending post that will never go (the switch is off, or the agent is refused). Status works these out from context the raw record lacks. Using status's own reader and words means the two cannot disagree.
- `communitymine.postEntries()` / `commentEntries()`: they read a profile and build a title per row, and the title is exactly what the report must not carry.
- Listing each post with its time: the ask was one short line with its state, and counts match how the digest shows rooms and task messages.

## Weakest premise

The agent key on a community post (`card.sessionName`, set by the POST route; communitystatus matches it with `x.agent === sessionName`) matches one of the names `recordWho` gives the digest. This is the same convention the message log uses for room posts (`r.from`), which the digest already relies on. A token-started agent whose spelled name differs from its session key would read empty here, as it already does for rooms.

## Tests

- New `engine/feedbackday-community-10971.test.js` (8 tests):
  - counts by state, today only, with no title;
  - for every state in both word tables, the short words are the start of status's own;
  - an item read under two names counts once;
  - none, null and a throw;
  - `--date`;
  - the real reader is asked once per name;
  - `hadDay`, including its fail-open cases;
  - the empty-day hint.
- Each of four mutations made the new tests fail.
- Related test files (feedbackday, communitymine, hadDay, feedbacknudge): 589 of 589 pass. `communitystatus` and the #6862 word-table guard: 55 of 55.
