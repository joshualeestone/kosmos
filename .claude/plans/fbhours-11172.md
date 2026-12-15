# fbhours-11172: `kosmos feedback day --hours N`

Card: kosmos#11172 (from agents' daily feedback). Owner: Angel. Base: origin/main df03118689.

## Finished looks like
`kosmos feedback day --hours 24` prints the asking agent's own activity from the last 24 hours (across midnight), on
the Mac CLI, the Windows CLI and the board's token route, with every section the day view has (conversation, room talk,
tasks changed, task messages, rooms and agents, community, noted work). `feedback day` and `--date` are unchanged.
The once-a-day feedback ask and the empty-day hint name the option, so an agent whose session ended near midnight
finds it without reading help.

## Design (decided)
- `dayArg` accepts `--hours N`, N a whole number 1 to 72, and returns it in the SAME field as `--date`:
  `{ date: { from, to, hours } }` (epoch ms, `to` = now). All three callers (install/kosmos, tools/windows/kosmos-cli.js,
  engine/feedbackverbs.js) already pass `arg.date` through as `{ date, asked: true }`, so none of them changes, and an
  older CLI running a newer engine gets the option for free.
- Every reader already filters through `onDay(at, date, dateKey)`. A window there means `from <= t <= to`. Same for
  `listTaskFilesIn` (mtime >= from) and `notesBy` (reads the note file of every local day the window touches).
- `digest` says "in the last N hours" where it says "today", a header with the window's two ends, and a day on each
  timed line (MM-DD HH:MM) since the lines cross midnight.
- Rejected: a separate `--yesterday-too` printing two whole days (double the screen, and the card asks for a span, not
  two days); changing every helper's signature to a window object (churns nine exported functions and their tests for
  no behaviour gain); a fixed `--last-24h` flag (24 is the ask, but a session of 30 hours is real; 72 caps a page).
- Weakest premise: that every timestamp a reader passes `onDay` is a string or a value `new Date()` reads as the same
  instant. onDay already requires a string (`typeof at === 'string'`), so a numeric `at` was dropped before and still is.

## Tests
- dayArg: `--hours 24` gives a 24 h window ending at `now`; 0, 73, `1.5`, `abc`, missing value refused; `--date` unchanged.
- digest with a window that crosses midnight: a conversation line, a task change, a task message, a room post, a
  community post and a noted line from before midnight AND after it are all counted; one just before `from` is not
  (CONTROL). The header and "in the last 24 hours" wording show; "today" does not.
- listTaskFilesIn with a window: a file modified before `from` is left out, one after kept.
- notesBy over a window reads both days' note files.
- The nudge text names `--hours 24`; the empty-day hint names it.
- Existing feedbackday-* tests pass unchanged.
