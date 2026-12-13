# briefcount-11005: one brief-size count across computers, and room under the cap (kosmos#11005)

## Finding
engine/create.brief-size-8735.test.js swapped the checkout's kosmos path for a 44-character stand-in. On Windows the
path has backslashes, so clipath.kosmosCliShown teaches the bare word and nothing was swapped: 6 commands x 38 = 228
short in pm. Mac and Linux agree exactly after PLATFORM_DELTA (measured on a Mac with process.platform faked as linux).
Not explained: about 102 more characters in the card's Windows figure. This PR's Windows CI prints the figure and the pm
brief by section on MEASURED lines (tools/windows-tests.js shows them from a passing file) for the first time.

## Changes
- clipath: test seam `shown`; the size test builds every brief naming the stand-in.
- Sandbox counted as one word in every spelling (both realpaths, slashes, doubled backslashes, case on Windows);
  leftover() fails by name on the sandbox folder or the command path left in a brief.
- MEASURED lines: largest five, and pm by section.
- Working rules: description cut from the reaction sections (doctrine 67), every rule kept. pm 42,485 -> 42,300.
  CEILING kept at 42,500 (199 left, Mac form).

## Rejected
- Lowering CEILING to the new figure (the ratchet): it would recreate the 15-character margin the card reports.
- Faking win32 on a Mac to measure Windows: node's path module is fixed at start, so paths are wrong.
- A golden total asserted across platforms: every rules edit would need it updated.

## Open after merge
Compare Windows and Linux MEASURED lines from CI; if they differ, the by-section line names the section.
