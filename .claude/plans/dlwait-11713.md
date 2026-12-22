# dlwait-11713: a refused-folder wait that runs out says where the third download went

Addresses #11713.

## Finished looks like

When the #5167 download self-check's refused-folder wait runs out (kosmos#8879), each ran-out line is followed
by one saying, for each of the three refused requests, whether the test server was asked for it, and which refused files
the Save-panel folder holds; and, 5 s after the download folder is writable again, one line saying which refused files
it holds by then. Nothing that decides a row or the build's verdict changes.

## Why

The 0.8.71 cut failed this arm once (about 1 in 15 runs). The system log of that run (pid 72929, 07:31 CST 12-22) shows
two refusals with POSIX 13 and the same seven other failures every passing run has; the third click (`deniedatt`, an
attachment) produced no failure at all, and the next arm began 15.85 s after the second refusal, which is the 15 s
wait running out. Two cases remain and the cut's output cannot tell them apart:

1. the click never reached the server (lost click: the request was never made);
2. the request was made but the download began late, after `whenDenied` restored the folder to 0700, so it saved into
   Downloads.

The detail line separates them on the next miss without anyone rerunning anything.

## Change

- `native-app/main.swift`, `ranOut` in the download self-check hatch: after the existing WAIT RAN OUT line (unchanged:
  `native-app.download-5167.test.js` pins it), print
  `download selftest wait detail (kosmos#11713): the test server was asked for /denied.txt yes, /denied2.txt yes, /denied-att no; the Save-panel folder holds [...]`.
  The first run-out also starts `listLater`, which waits until the download folder is writable again (whenDenied's
  chmod, which stays exactly as on main and is pinned by the existing test), then 5 s more, and prints
  `download selftest wait detail (kosmos#11713): 5s after the download folder was writable again it holds [...]`.
  Listings show only file names starting `denied`. Paths and file names only: request heads are never printed.
  A refused file whose click has not happened yet reads `(not clicked yet)`, not `no` (review round 2). The later
  listing waits at most 60 s for the folder to be writable and prints once; if it is still waiting when the rows begin, it prints then instead. An exit before the rows
  can still drop it; the asked line has printed by then.
- `native-app.download-5167.test.js`, the kosmos#8879 test: the detail line is printed inside `ranOut`, after the ran-out
  line, and contains none of the bundle build's case-arm tokens (read from the script, like the ran-out line), so it
  cannot take the build's verdict.

## Rejected

- A longer wait: hides a lost click instead of explaining it (Liu m10575, do not loosen the check).
- Changing the row texts: they are pinned in several places and are read after the wait, when a late download may
  already have landed, which blurs exactly the distinction wanted.
- Making the cut set `KOSMOS_APP_LOG`: the app log would help too, but it is a file beside the cut log that someone has
  to go and find; a line in the cut's own output is read with the FAIL rows.

## Weakest part

Review round 1 found that the first version listed the download folder while it was still 0500, so it could never
show a late save; the listing now waits for the folder to be writable plus 5 s. A download that starts later than that
5 s still reads as "asked yes, not saved". The later listing reads the asked flags again (review round 5), so a request
that reached the server only after the wait ran out reads "yes" there; one that arrives later still reads "no". Measured with the 0.0 s control: the later line printed
`[denied.txt, denied2.txt]`, the late-save case itself.

## Validation

- `node --test native-app.download-5167.test.js` (with the unset agent token, per run-tests memory).
- Build with the cut's own swiftc line and run `--kosmos-app-download-selftest` once: verdict unchanged (all good,
  same row count), no detail line in a passing run.
- A control that the detail line prints: a local-only build with `refusedWaitSeconds` set to 0.0 must print the
  detail line (not committed).
- Heavy runs only when `tools/who-has-the-box.sh` says the machine is free (0.8.72 cut on Mortals from 12:27 CST).
- No push or PR until Baron lifts the 0.8.72 hold.
