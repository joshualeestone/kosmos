# persondigest-9944: "Your day" for the person (kosmos#9944)

**Card:** the person should not have to read every room post to learn what finished today and what is waiting on them. Build a short digest from task data and show it in the app, switchable.

**Finished looks like:** on the all-projects Tasks screen, a "Your day" band above the tiles lists what finished today and what agents held for the person, with each hold's reason and suggested answer. A switch in Settings > Computer turns it off. Measured on the throwaway shot board (design shots, card comment 7428139792), and the engine was run once against the real board on this Mac: 2 finished, 2 waiting, and the app icon count was also 2.

## Design calls (card comment 7427573814)
- **Source is task data, never room text.** Finished = tasks whose close time (tasks.closedAtOf) is today, leaving out closes that are not completions (replacedBy, closedUnrun). Waiting = open tasks held for the person (`onHold` + `onHoldForPerson`), the app icon count's rule (tasks.heldForPersonCount). Rejected: summarising room posts, which would need a model call and could misreport.
- **Archived and paused projects are left out**, as the app icon leaves them out.
- **Where it shows:** inside the Tasks band, above the tiles, not as a new body child (web.consolidated-980 holds the body's 42-row budget, already used). It shows on the all-projects view only, since it covers the whole day. Rejected: the home grid (no row left) and #board-msg (a notice slot, not a panel).
- **Switch:** `yourDay` in the board's settings, on unless set to false, painted with the app icon switch's pattern: hidden until it is read, a click saves and repaints from the board's answer, and a failed read never writes over the stored value.
- **Errors:** an unreadable store or a failed fetch says "We could not read your day just now", never an empty list.
- **Lists are capped:** at most 20 per list from the engine (MAX_EACH) and 5 shown per list on the page, then "and N more".

## Files
- engine/persondigest.js: `digest()` (pure, inputs injected) and `yourDayOn()`.
- server.js: `GET /api/your-day`; `yourDay` in GET and POST /api/settings (boolean only, otherwise 400).
- web/index.html: the band and its reader (`tskDayRead`, its own epoch); the Settings box (`paintYourDay`, `saveYourDay`).
- docs/browser-checks/mobile-shots.js: shot screens tasks-yourday-9944 and settings-yourday-9944.
- Tests: engine/persondigest-9944.test.js, server.yourday-9944.test.js (sandboxed store).

## Weakest premise
That "today" in the person's sense is the board computer's local day (feedback.dateKey), the same day the agents' daily feedback uses. A person reading from a phone in another time zone sees the board's day, not theirs.

## Not in tools/windows-tests.js
Nothing here branches on the host: the engine is a pure function over a snapshot, and the route reads the store through the same helpers as every other route. The list is opt-in for host-specific behaviour.

## Validation (focused; Splinter 11-30)
Both new test files; every web.* test and every test that reads web/index.html (7,719 tests, 0 failures); the meta tests (tmpscope-first, fixture-discipline, all-node-tests-considered, win32-separator, windows-tests list: 103 tests, 0 failures). CI runs the suite.
