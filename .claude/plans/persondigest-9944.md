# persondigest-9944: "Your day" for the person (kosmos#9944)

**Card:** the person should not have to read every room post to learn what finished today and what is waiting on them. Build a short digest from task data and show it in the app, switchable.

**Finished looks like:** on the all-projects Tasks screen, a "Your day" band above the tiles lists what finished today and what is waiting on the person, and the waiting count always equals the Needs Your Decision tile under it. Every row opens its task (a question opens its agent). A switch in Settings > Computer turns it off. Seen on the throwaway shot board (design shots on the card).

## Design calls (card comment 7427573814)
- **Source is task data, never room text.** Finished = tasks whose close time (tasks.closedAtOf) is today, leaving out closes that are not completions by the engine's rule (tasks.closedUnrunOf, now exported: a task replaced after its record said it ran still counts, #8736). A parent and its parts each count on the day each closed. Rejected: summarising room posts, which would need a model call and could misreport.
- **Waiting is the Needs Your Decision tile's own set** (Mona Lisa's design review, must-fix 1, card comment): the tile's decision rows (tasks.taskState 'decision': an agent waiting on the person, or a task held for them) plus agents' questions no task carries (tasks.askingWithoutTask). The page builds it in the same paint, from the same two arrays the tile counts, so the band and the tile cannot disagree. The first version took held tasks only and read "Nothing is waiting on you" above a tile saying 1. It is not the app icon count either, which also adds unread messages. The route therefore serves only Finished; one rule for "waiting" lives in tasks.js.
- **Every row is a button** (must-fix 2): a decision row opens its task as the list's title does, a finished row opens it by project and number (it may be outside the tasks view's data), a question opens the agent (Answer). Focus ring, 44 px tall where the pointer is coarse, and the band's own attributes so focus restore after a repaint never lands on the list row of the same task.
- **Archived and paused projects are left out**, as the app icon leaves them out.
- **Where it shows:** inside the Tasks band, above the tiles, not as a new body child (web.consolidated-980 holds the body's 42-row budget, already used). It shows on the all-projects view only, since it covers the whole day. Rejected: the home grid (no row left) and #board-msg (a notice slot, not a panel).
- **Switch:** `yourDay` in the board's settings, on unless set to false, painted with the app icon switch's pattern: hidden until it is read, a click saves and repaints from the board's answer, and a failed read never writes over the stored value.
- **Errors:** an unreadable store or a failed fetch says "We could not read your day just now", never an empty list.
- **Lists are capped:** at most 20 from the engine (MAX_EACH), and 5 shown per list on the page (3 on a narrow screen, so the tiles stay on the first phone screen), then "and N more".
- **Both empty is one line**: "Nothing finished yet today, and nothing is waiting on you." The project name is quiet (not bold), so the task's words carry the row.
- **Hidden** when off, on one project's view, under a search or a Created window (the tile then counts a filtered set and the band is about the whole day), and until both reads have answered. When the agents could not be read (the tile shows "?"), the band lists what it has and says it may be missing some.
- **Fresh as the Tasks view is:** Finished is read when Tasks loads (each tskLoad), and again on a board poll while Tasks is open once the last read is 10 minutes old, so a screen left open over a quiet night moves to the new day. Which tasks count as today is the board's call (the person's timezone if set). The page checks only its own calendar, so that it never shows an answer past midnight: a good answer is shown and kept over a failed read only on the same browser day and under 20 minutes old, and the poll re-reads once that day changes. Known limit (review round 8, deferred): this is the browser's calendar, so when the person's Settings timezone differs from the browser's, the band can show the day just ended for up to 20 minutes after the person's midnight, or hide early. The fix is for the route to send the instant its day ends and the page to re-read then. A read that ends in "could not read" is retried after 30 seconds. A failed read keeps the switch's Off. An error in the band is caught in tskPaint, so it can never blank the Tasks screen. Waiting repaints with every tile paint, and the tile and the band count through one function (tskDecisionCount). "and N more" under Waiting is a button that picks the Needs Your Decision tile, which lists them all.
- **Paused projects differ between the columns on purpose:** Finished leaves them out (as the app icon does); Waiting keeps whatever the tile counts, because the band must equal the tile.

## Files
- engine/persondigest.js: `digest()` (pure, inputs injected) and `yourDayOn()`.
- server.js: `GET /api/your-day`; `yourDay` in GET and POST /api/settings (boolean only, otherwise 400).
- engine/tasks.js: exports closedUnrunOf.
- web/index.html: the band (`tskDayPaint`, called from `tskPaint`; `tskDayRead`, its own epoch; `tskOpenDayTask`); the Settings box (`paintYourDay`, `readYourDay`, `saveYourDay`, the app icon switch's shape).
- docs/browser-checks/mobile-shots.js: shot screens tasks-yourday-9944 and settings-yourday-9944.
- Tests: engine/persondigest-9944.test.js, server.yourday-9944.test.js (sandboxed store), web.yourday-9944.test.js (the band's own functions on a stand-in page: the tile's set, buttons, escaping, caps, errors, hiding).

## Weakest premise
(Review round 5.) "Today" is the person's own day when they set a timezone in Settings (#1668, the setting the board already keeps for agents' time), through persondigest.dayKeyIn; with none set it is the board computer's local day, the day the agents' daily feedback uses. The weak spot left: a person who never set a timezone and reads from a phone in another zone sees the board's day.
## Not in tools/windows-tests.js
Nothing here branches on the host: the engine is a pure function over a snapshot, and the route reads the store through the same helpers as every other route. The list is opt-in for host-specific behaviour.

## Validation (focused; Splinter 11-30)
The three new test files; every web.* test, every test that reads web/index.html, every test naming closedAtOf or closedUnrunOf, and the meta tests (tmpscope-first, fixture-discipline, all-node-tests-considered, win32-separator, windows-tests list): 635 files, 7,892 tests, 0 failures. CI runs the suite.
