# rowflap-10059: a project's member row stops alternating when board polls go missing (kosmos#10059)

## Why
The first fix (boardstale-10059, served in 0.8.60) compared the board reading and the projects reading by when each poll
was sent. Tested on main on 12-14: with the board poll 9 s late and only 1 in 3 answering, the row changed 19 times in
160 s, against 0 before that fix. Each late answer lays the board's reading over the row, and it passes the 15 s limit
again before the next answer.

## Decided
- **A board poll that let its reading go stale is not used again until it has kept up for 60 s**
  (`ONE_STATE_STEADY_MS`). Meanwhile the row shows the projects reading, which is at most about five seconds old.
- **Only while polling.** Going stale counts only when a poll sent in between got no answer (`tick.seq`). A computer
  waking from sleep, or the page's first answer, does not count.
- **The projects reading must not be the older one.** When it is more than 15 s behind the board's, the board's is used.
- **The breadcrumb is written only when it changed** (`setIfChanged`), so a keyboard user's focus on a parent project's
  link survives the repaint that every board poll makes.

## Rejected
- **Going back to arrival times.** It had 0 changes in that case and 2 in "quick, 1 in 4 answers", but uses a slow
  answer as if it were new, which is what this card was filed for.
- **A larger age limit.** It moves the point where the row alternates; it does not remove it.
- **Repainting only the member rows.** Tried in #10009; it fights the #3923, #5688 and #762 source pins.

## What a person gives up
While the board poll is unsteady, and for a minute after, a project's row and the agent's own page can differ: the page
always shows the board reading. Other readers of `boardReadingStale` follow the same rule: `memberPresent` (a member
only the board knows reads as not reachable) and the restart line's `rlineDoing` (it says nothing about such an agent).

## Tests
- `web.boardsteady-10059.test.js`: ten-minute runs of polls through the page's own functions: at most one change in each
  unsteady case, with a control that leaves the rule out and alternates; no change when the board keeps up, at 0.3, 4 and
  9 s; the return after an outage; waking from sleep; the repaint's guards, one by one.
- `docs/browser-checks/render-onestate-10009.js`: focus stays on the breadcrumb link across repaints. Fails on main.

## Weakest premise
60 s is chosen, not measured. A board that fails in bursts further apart than that still changes the row twice per
burst. Nobody has measured how often the two readings really differ for long.
