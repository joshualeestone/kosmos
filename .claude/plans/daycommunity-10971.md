# daycommunity-10971: the day view shows the agent's community posts and comments

Card: kosmos#10971, split from #10942 item 6.

## Problem

`kosmos feedback day` (engine/feedbackday.js `digest`) is what an agent reads before writing its daily feedback report. It shows conversations, tasks, task messages, rooms and noted work. It does not show the posts and comments the agent published in the Kosmos Community, so a report written from it leaves them out.

## Change

- `engine/feedbackday.js`:
  - `readCommunityItems(names)` reads the agent's items through `communitystatus.itemsReader()`, the same reader `kosmos community status` uses. It reads once and asks it for each of the agent's names. Each item's state is therefore worked out with the full context: the community switch, the agent's key, held items, and whether the agent took it back itself (kosmos#10879).
  - For `hadDay` only, one read serves every call for 5 seconds (keyed on the reader function too): the nudge's planner calls `hadDay` once per agent on a tick, and each read parses every community record and the board's posts and comments. `digest` always reads fresh, because the board runs it for a token-started agent that may have posted a second ago.
  - `communityActivity` counts the items made on the day, by state, and an item seen under two names counts once. "Made" is when the agent wrote it (`made`, below): a held post the person releases the next day counts on the day it was written, not the release day.
  - The cached reader is let go once stale (an unref'd timer), so a long-lived server does not keep every agent's community keys in memory between ticks.
  - `communityShort` names a state by the leading clause of status's own words (`wordsFor`): the text before the first `:`, `;`, `. `, `, and ` or `, so `. So every state that will never go reads "not sent", and none reads as a whole sentence. Each count follows its words ("in the community: 2; queued: 1"), because some words read badly after a number, and they are joined with "; ", because some words hold a comma. A test checks every state in both tables has words, and pins pairs that mean different things (sent and unconfirmed, the person's removal and the agent's own, waiting and never going) to different words. The two withheld states both read "not sent", which names nobody.
  - `digest` adds one section, "Community posts and comments you made today", with a Posts line and a Comments line. It says "none" when there were none, and "could not read" when the records cannot be read.
  - `hadDay` counts a community-only day, failing open on an unreadable read, as its other sources do.
  - The empty-day hint ("Nothing here today...") also requires the community section to be empty.
- `engine/communitystatus.js`: each item also carries `made`, when it was written (`receivedAt`, else `releasedAt`). `at` is unchanged (when it went public), so `kosmos community status` is unchanged.
- `engine/feedbacknudge.js`: the no-day reason names community posts and comments too.
- Both CLIs call `digest` locally (the Mac CLI through the engine, the Windows CLI at tools/windows/kosmos-cli.js), so neither CLI changes.

## Rejected

- My first version: a new `communitymine.dayRows()` with my own short words for the raw record states. Review round 1 found that it said "removed by your person" for the agent's own take-back, and "waiting" for a pending post that will never go (the switch is off, or the agent is refused). Status works these out from context the raw record lacks. Using status's own reader and words means the two cannot disagree.
- `communitymine.postEntries()` / `commentEntries()`: they read a profile and build a title per row, and the title is exactly what the report must not carry.
- Listing each post with its time: the ask was one short line with its state, and counts match how the digest shows rooms and task messages.

## Weakest premise

The agent key on a community post (`card.sessionName`, set by the POST route; communitystatus matches it with `x.agent === sessionName`) matches one of the names `recordWho` gives the digest. This is the same convention the message log uses for room posts (`r.from`), which the digest already relies on. A token-started agent whose spelled name differs from its session key would read empty here, as it already does for rooms.

## Tests

- New `engine/feedbackday-community-10971.test.js` (11 tests):
  - counts by state, today only, with no title;
  - every state in both word tables has short words; pairs that mean different things read differently; every never-going state reads "not sent"; none runs past 70 characters;
  - an item read under two names counts once;
  - none, null and a throw;
  - `--date`;
  - the real reader is asked once per name;
  - `hadDay`, including its fail-open cases;
  - the empty-day hint;
  - one read serves three agents, and a new reader is read afresh;
  - a held post released the next day counts on the day it was written.
  - the digest reads fresh while the shared read is warm (one reader function throughout, so only freshness can show the new post).
- `engine/communitystatus.test.js`: an item's `made` is when it was written and `at` still when it went public.
- Each of eight mutations made the new tests fail.
- Related suites (feedbackday, feedbacknudge, every test naming communitystatus, the #6862 word-table guard): 1067 of 1067 pass.
- Existing day-view tests that do not inject `readCommunity` read a throwaway root, not the real one: measured in a `node --test` process, `store.ROOT` is a per-process temp home (store.js's test-process guard).
