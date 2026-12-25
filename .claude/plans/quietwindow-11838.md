# kosmos#11838: a project-level quiet window that merge and push helpers read

## Why
A builder who announces a window in which nothing should change a shared site (a cut, a promote, a deploy) has only a
message to carry it. A merge landed in the first minutes of one on 2026-12-24 because nothing on the board knew. The card
asks for a window an agent sets with one command, and a check a merge or push helper runs that refuses while the window
is open, naming its owner and end time.

## Shape
One new `project` subcommand in both CLIs, `quiet`, with three forms:

- `kosmos project quiet <project-id> <site> --until <time> ["<why>"]` sets a window on `<site>` from now until `<time>`.
- `kosmos project quiet <project-id> <site> --end` ends it early (only whoever set it, or the screen).
- `kosmos project quiet <project-id> --check [<site>]` is what a helper runs. It exits 0 with "open" when no window covers
  the site, and **4** with the site, owner, end time and why when one does (1 or 2 on an error, so a helper merges only on 0).
  With no site it lists every open window and exits 4 if there is any.

`<site>` is a short name the project agrees on (`staging`, `kosmos-relay`, `main`): 1 to 40 of `A-Z a-z 0-9 . _ -`.
`<time>` is read by the board, not the CLIs, so both CLIs pass it through: an ISO time (`2026-12-24T23:00Z`), or a length
from now (`90m`, `3h`). A window ends no later than 24 hours after it is set, so a forgotten one clears itself.
The reason is at most 200 characters.

## Storage and route
- `engine/quietwindows.js`: pure helpers (validate a site, read an until, list the open windows at a time, set, end) over
  a `quietWindows` array on the project record (`projects.json`), written through `projects.mutate`. Each entry:
  `{ site, from, until, by, owner, because }`, times ISO. A site is lower case (Staging and staging are one site) and
  starts with a letter or digit, so a mistyped option after `--check` is a usage error, never a site that reads open.
  `owner` is never listed and carries its kind: `agent:<session name>`, `screen:person`, or `process:unnamed` (every
  unnamed process shares that one, as unnamed processes share one name in task add). A reason is one line of printable
  text (no control character), and the room note quotes it through `othersWordsOneLine`. Square brackets in a reason or a name
  are kept as round ones, so no marker can be spelled in `--check` output, and both CLIs quote the reason there.
- Both CLIs send what `project role` sends: the Mac `agent_board_token` (no board token for a token-only agent) and
  `from_pane`, Windows no person option. The write's answer carries `told` (false when the room note was not written),
  and the CLIs say which. Windows past their end are dropped on the next write and never listed.
  One window per site: setting a site that already has an open window replaces it only for the same owner; another
  owner's open window is refused, naming it.
- `GET /api/project/<id>/quiet[?site=<site>]` answers `{ windows: [...] }` (open ones only).
- `POST /api/project/<id>/quiet` with `{ site, until, because }` sets; with `{ site, end: true }` ends.
- The caller is worked out as task add and records do (`processCaller`, header token first). An agent named that way
  must be on the project to set or end a window (`notOnProjectRefusal`, 403). `by` is its display name; ownership is
  compared on its session name (`owner`, never listed), so a display rename keeps the window its own. The screen is
  "the person", an unnamed process "Someone".
- Both methods are on `AGENT_TOKEN_ROUTE_PATTERNS`, so a helper running with only its agent token can use them. The read
  narrows such a caller to its own projects (`agentTokenOnlyCaller`, `tokenOnlyOnProject`), as the room and records
  reads do; `server.agent-token-sender-570.test.js` pins the pattern and the ninth narrowing call site.
- The room is told when a window is set and when one is ended early, with `messages.roomNote`, as a project pause is.

- The route lets the screen (a request the page sends) end any window, but the page has no quiet-window control yet,
  so the refusals name only the owner: a window whose owner is gone runs out by itself within MAX_HOURS. A page control
  for the person is the follow-up that would make "the screen can end it" true to say.

## Not in this card
A web or iPhone view of the window, and wiring the fleet's own merge and push helpers to call `--check` (they live
outside this repo).

## Tests
- `engine/quietwindows-11838.test.js`: site and until validation (ISO, `90m`, `3h`, past, over 24 hours), set, replace by
  the same owner, refuse another owner, end by the owner, refuse end by another, expiry.
- `server.quietwindow-11838.test.js`: a real board; set through the route as an agent token, read it back, the room note,
  `--check`'s data for a covered and an uncovered site, end, and the 404 for an unknown project.
- `cli.project-quiet-11838.test.js`: the Mac CLI against a fake board: set, end, `--check` exit 0 and 4 with owner and end
  time printed, usage errors exit 2 before any request.
- The Windows CLI's `project quiet` in `tools/windows/kosmos-cli.js` with a test beside the existing Windows CLI tests.

## Weakest premise
That helpers will call `--check`. The board cannot stop a `git push` or a GitHub merge itself; this gives every helper one
reliable thing to ask. What would change my mind: a request for the board to hold merges itself, which needs a GitHub
side (a required status) and is a different card.
