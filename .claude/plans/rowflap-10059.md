# rowflap-10059: a project's member row stops alternating when board polls go missing (kosmos#10059)

## Why
The first fix (boardstale-10059, served in 0.8.60) compared the board reading and the projects reading by when each poll
was sent. Tested on main on 12-14: with the board poll 9 s late and only 1 in 3 answering, the row changed 19 times in
160 s, against 0 before that fix. Each late answer lays the board's reading over the row, and it passes the 15 s limit
again before the next answer.

## Decided
- **A board poll that let its reading go stale is not used again until it has kept up for 60 s**
  (`ONE_STATE_STEADY_MS`). Meanwhile the row shows the projects reading, normally at most about five seconds old.
- **Only while polling.** Going stale counts only when a poll sent in between got no answer (`tick.seq`). A computer
  waking from sleep, or the page's first answer, does not count; nor does a poll that was out when it slept, because the
  polls were not going out every few seconds (`ONE_STATE_POLL_GAP_MS`, 10 s a poll).
- **An answer older than the one on screen is dropped** (review 1). Polls overlap, and storing it moved the reading back
  in time, so the row alternated with no poll lost.
- **The projects reading gives way only when it is over 60 s behind the board's** (review 1). At 15 s the row alternated
  when both polls were poor.
- **A member the projects roster does not carry keeps the 15 s rule alone** (review 1). It is stopped, or waiting on a
  trust prompt, and only the board knows it; the wait would hide its red. Its row can still alternate while the board
  poll is poor, as it does today.
- **The breadcrumb is written only when it changed** (`setIfChanged`), so a keyboard user's focus on a parent project's
  link survives the repaint that every board poll makes.

## Rejected
- **Going back to arrival times.** It had 0 changes in that case and 2 in "quick, 1 in 4 answers", but uses a slow
  answer as if it were new, which is what this card was filed for.
- **A larger age limit.** It moves the point where the row alternates; it does not remove it.
- **Repainting only the member rows.** Tried in #10009; it fights the #3923, #5688 and #762 source pins.

## What a person gives up
While the board poll is unsteady, and for a minute after, a project's row and the agent's own page can differ: the page
always shows the board reading. The restart line's `rlineDoing` says nothing about what an agent is doing meanwhile, so
its main button is Not now; Restart stays there.

## Tests
- `web.boardsteady-10059.test.js`: ten-minute runs of polls through the page's own functions: at most one change in each
  unsteady case, with a control that leaves the rule out and alternates; no change when the board keeps up, at 0.3, 4 and
  9 s; the return after an outage; waking from sleep; the repaint's guards, one by one.
- `docs/browser-checks/render-onestate-10009.js`: focus stays on the breadcrumb link across repaints. Fails on main.

## Weakest premise
60 s is chosen, not measured. A board that fails in bursts further apart than that still changes the row twice per
burst. Simulated over ten minutes, 200 runs each: with half the board polls lost at random the row still changes about 5
times (15 without the rule); with both polls losing half, about 5 (9 without). Nobody has measured how often the two
readings really differ for long.
