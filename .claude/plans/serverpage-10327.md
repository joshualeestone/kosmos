# serverpage-10327: a server.js or web/sw.js change runs a small named set of page checks

Card: kosmos#10327, part 2 (Renet built part 1 on `pageword-10327`). Splinter asked for it 12-07 01:25 CST.

## Finished looks like

A pull request that changes `server.js` or `web/sw.js` starts the page job, and that job runs the checks named in one
file (`docs/browser-checks/server-reads.txt`) on top of the fixed allowlist; the three checks #10048 broke are on it,
the file says how a check earns a place, and the cost is counted from last week's merges.

## Change

- `.github/workflows/browser-checks.yml`: `server.js` and `web/sw.js` added to the job's path trigger.
- `docs/browser-checks/server-reads.txt`: the named set (render-otheraccounts-6178, render-allagents-4812,
  render-avatar-bundle-9672), each with the change that broke it, and the rule for joining.
- `tools/bc-pr-select.js`: a change to either file (or to the list) selects every listed check, reason
  `server <file>`. A listed name the driver cannot run throws, so the select job records select_failed and
  `browser-checks` goes red, rather than the name being dropped by `add()`'s silent filter. The list's checks are all
  Linux (bc-mac-only split), so they ride the Linux job.
- `tools/test-browser-checks-workflow.sh`: pins the two new trigger entries, each with its closing quote.
- `browser-checks-pr-select-4119.test.js`: the #10048 replay (09a72eaa92~6..09a72eaa92 selects all three), the list
  as it stands, a bad name stopping the selection, and select() with and without a server change.

## Cost, from last week's merges (merged 11-30 06:00Z to 12-07 06:00Z, `gh pr list`, 369 pull requests, none at the
100-file cap)

- 98 touched `server.js`, 1 `web/sw.js`. **67 touched one of them and nothing already on the trigger list**: those are
  the new runs (the card counted 68 of 364 over a slightly different window).
- Each run is three jobs: select (ubuntu, mean 1 min), browser-checks (ubuntu, mean 25 min, max 55), and
  browser-checks-macos (mean 5 min), means over the last 8 green pull-request runs. The fixed allowlist holds 4
  Mac-only checks, so the Mac job runs on every one.
- **About 201 more jobs a week: 67 Linux check jobs, 67 Mac jobs, 67 select jobs**, roughly 35 runner-hours.
- The other 31 server-touching pull requests already started the job; they now also run the three checks (a few
  minutes longer, no new jobs). Not measured: how long the three take on a hosted runner.

## Rejected

- The whole page layer on every such pull request: about 400 jobs a week at the 40-runner ceiling (Renet's Read 2).
- The trigger alone: the fixed allowlist holds none of the three, so it would not have caught #10048.
- A marker line in each check (as `Browser-check-functions` works): Splinter asked for the list in one file, and one
  file makes the set's size, which is its cost, visible in a single diff.

## Weakest premise

That the set is the right one. It catches the next server break only if a check that sees it is listed; the nightly
full run is the backstop for the rest, and it is not green today (kosmos#10226).

## Not run here

No browser and no CI run: the first real run is this branch's own pull request, which waits until #10326 is on main.

## Review state (12-07 01:49 CST)

Blind rounds (round 1's first spawn died on an API overload and was re-run): 1 Sonnet (1 warning: the workflow
header and caveat 3 still said server.js does not trigger; fixed, with 4 nits), 2 Opus (3 warnings: the README, the
selector's NOT DIFFED paragraph and caveat 3's opening and closing still said so; fixed, plus a missing-list test that
really reads a missing file), 3 Sonnet (nits only): converged at 3caa4f9369. Open nits: a comment above
readServerList that describes serverReads; the replay's `~6` range is fixed to #10048's six commits; the header's
"63 assertions" count is pre-existing. Still to run: the final validation pass and the proof file, then the pull
request, after #10326 is on main.

Final validation (02:07) failed on browser-checks-indexed.test.js: the README's script index reads any backticked
`name.js` as a check, and the new README lines named `sw.js` and `server.js` that way. Fixed (0f85424dfa,
8c102c451b); the rerun passed (575 pass, audit clean). Those fixes reopened the loop: round 4 (Opus) found that the
README and the selector header said other web/ files start the job, which they do not (fixed), plus nits.
