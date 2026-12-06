# launchprobe-9486 (kosmos#9486 slice 16)

## Measured first (12-05, this Mac's 0.8.47 board, board.log [loop-held] since its 02:16:47Z start)
`create.js:506` (run's execFileSync) held the loop 5.3 s overnight, about 100 ms a call under load: GET /api/status's
offline rows ask launchd two fleet questions every poll (create.disabledJobs: print-disabled; create.runningJobs: list).

## In this branch
- engine/create.js: runAsync (run's seams in run's order; execFile); the two launchctl answers read by shared
  functions (macDisabledFrom, macRunningFrom); launchProbesForStatus: Mac only, one read shared by the requests that
  arrive meanwhile, awaited at most 1 s, read into this world's names by each request, nothing kept past a read.
- server.js buildStatusBody: awaits it right after the gather; the offline rows use it, or the synchronous probes
  when it is null (another platform, or the wait ran out).

## Call
Nothing kept past a read. Rejected: a 2 s keep (the #1704 tests caught it serving an agent's old switched-off state
to the next poll; a person who just switched an agent off would see the old sentence).

## Weakest premise
That launchctl answers inside 1 s off the thread under load. Past it, the rows ask synchronously as before, so the
worst case is today's cost plus up to 1 s of reply latency.

## Tests
engine/create.launchprobes-9486 (5, new): same names as the sync probes; a failed probe keeps its contract; shared
read + bound; non-Mac skip; the route's wiring. #1704 offline-row and world-switch suites pass unchanged.
