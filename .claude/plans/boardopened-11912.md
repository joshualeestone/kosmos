# boardopened-11912: beside "not shown yet", say whether the person's board was open since the hold

Card: kosmos#11912 (feedback on 0.8.78, Windows, 12-27), follow-up to kosmos#11611. Taken by PigeonPete (night shift).

## The problem
A for-you hold that reads "its question not shown on the person's screen yet" for days leaves its agent unable to tell
"the person has not opened the board" from "they opened it, and this hold was never drawn". The agent cannot decide
whether to ask again.

## Finished looks like
`kosmos task list` (the held group) and `kosmos task show`, on the Mac and Windows CLIs alike (both print from
engine/tasklist.js), add after "not shown yet" one of:
- `; their board has been open on their screen since you asked, last at <local time>`
- `; their board has not been open on their screen since you asked, last at <local time>`
- `; no time their board was open on their screen is recorded yet`
- `; their board was last open on their screen at <local time>` (a hold asked before onHoldAskedSince was kept, #11853)

An older board sends no `personBoardOpenAt` key and nothing is said. A shown question carries no open time.

## Premise checked first (the card's weakest premise)
No board-wide "person opened the board" time existed on main 91b8de3893. The only view record is per task page
(engine/taskseen.js, #6947), which misses a person who looks at the board but not that task. So one is added.

## Calls, each reversible in a commit
- **"Open on their screen", never "seen" or "looked at".** It means the page was on a visible tab with the focus (the
  same gate as #11611's holdShownSweep). It says nothing about what was on the page.
- **Only the latest time is kept** (Splinter, 12-27 17:46): one file, `<data>/board-open.json`, overwritten. No history.
- **Agent-facing only** (Splinter 12-27 17:46, and Josh's 12-17 absolute-simplification ruling): nothing on the person's
  screens draws it. The page only posts; it never reads the time back (pinned in web.board-open-11912.test.js).
- **Page only**: `POST /api/board-open` takes isViaScreen, as the hold-shown and seen routes do, so an agent token
  cannot say the person looked. A tokenless local process that sends a browser's headers can, as for those routes.
- **Once a minute at most**: the page sends at most once a minute while the board stays open (it checks every 5 s).
  The board writes every send it gets, so the kept time is always the latest (review 1: a server-side minute window
  let a future time stick and could drop an open just after the ask). Three failures in a row stop the timer until
  the tab comes back or gets the focus.
- **"Since you asked"** compares against `onHoldAskedSince` (engine/tasks.js, set when the question now standing began).
- **Its own file, not under task-chats/**, so the room's progress allowance does not count the person looking as progress.
- The new phrases join engine/markwords.js, so a task title copying them is printed quoted.

## Weakest premise
That a visible, focused tab means the person's eyes were on the board. A screen left on with nobody there still counts
as open; a board read on a second screen while another app has the focus does not. The first makes "open since" too
generous (the agent may wait when it should ask again), which is the direction the card asked about; the second only
makes the agent ask again. Review 2 (reasoned from source, not measured): any browser tab on the real board counts,
an agent's own automated browser included, since headless Chromium reports a visible, focused page; that is generous in
the same direction, and #11611's holdShownSweep shares it.

**Resolution is one minute.** The page sends at most once a minute, so a person who had the board open when the
question was asked and left within that minute reads as "not been open since you asked". That errs toward asking again.

## Not in this slice
The phone apps (a phone's browser showing the board runs this page and counts; the native apps do not), and any nudge.

## Tests
- engine/boardopen-11912.test.js: latest only, one file, every open written, unreadable file.
- engine/tasklist.boardopen-11912.test.js: the four wordings, an older board, a shown question, a title that copies them.
- server.board-open-11912.test.js: page-only route; the row's null then time; ordinary hold and shown row carry none;
  opened before the ask reads as not since.
- web.board-open-11912.test.js: the visible-and-focused gate, once a minute, three failures stop the timer and a
  return clears them, the wiring, and that the page never reads the time.
- Mutants: dropping the words call fails 3 tasklist tests; dropping the server field fails 2 server tests.
