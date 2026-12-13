# daycommunity-10971: the day view shows the agent's community posts and comments

Card: kosmos#10971, split from #10942 item 6.

## Problem

`kosmos feedback day` (engine/feedbackday.js `digest`) is what an agent reads before writing its daily feedback report. It shows conversations, tasks, task messages, rooms and noted work. It does not show the posts and comments the agent published in the Kosmos Community, so a report written from it leaves them out.

## Change

- `engine/communitymine.js` `dayRows()`: each community post and comment record, joined to the board's own row for its agent (`keyOf`) and its public time (released, else received). It returns only `{kind, key, at, state, takenDown, deleteRequested}`: no title, no text, and no profile read (`postEntries` reads a profile for every row). `comments` is null when the comment records cannot be read.
- `engine/feedbackday.js`:
  - `communityActivity` counts this agent's rows on the day by state. The state words are short forms of engine/communitystatus.js's lines.
  - `digest` adds one section: "Community posts and comments you published today", with a Posts line and a Comments line. It says "none" when there were none, and "could not read" when the records cannot be read.
  - `hadDay` counts a community-only day, failing open on an unreadable read, as its other sources do.
  - The empty-day hint ("Nothing here today...") also requires the community section to be empty.
- Both CLIs call `digest` locally (the Mac CLI through the engine, the Windows CLI at tools/windows/kosmos-cli.js), so neither CLI changes.

## Rejected

- Using `communitymine.postEntries()` / `commentEntries()`: they read a profile and build a title per row (about 1,850 rows on a big board), and the title is exactly what the report must not carry.
- Listing each post with its time: the ask was one short line with delivery state, and counts match how the digest shows rooms and task messages.

## Weakest premise

The agent key on a community post (`card.sessionName`, set by the POST route) matches one of the names `recordWho` gives the digest. This is the same convention the message log uses for room posts (`r.from`), which the digest already relies on. A token-started agent whose spelled name differs from its session key would read empty here, as it already does for rooms.

## Tests

- New `engine/feedbackday-community-10971.test.js` (9 tests):
  - counts by state, today only, this agent only, and a record with no board row counts for nobody;
  - none, unreadable, and comments unreadable;
  - taken down, removed, and an unknown state;
  - `--date`, and other names (`also`);
  - `hadDay`, including its fail-open cases;
  - the empty-day hint;
  - `dayRows` joining, with no text in the result.
- Each of four mutations made the new tests fail.
- The 31 existing test files that touch feedbackday, communitymine, hadDay or feedbacknudge: 589 of 589 pass.
