# wintimes-table: rebuild tools/windows-test-times.json

Finished means: the time table names more than 80% of the files the Windows job selects, with room to spare, so a PR that adds one Windows-selected test file no longer fails engine/windows-tests-1777.test.js (kosmos#9753 and #9562's checks) on the merge with main.

- Why: on main (25fdd76a1b) the table named 879 of 1098 selected files (80.05%), and both checks need more than 80%. #10811 and #11331 each add one file (879 of 1099, 79.98%) and were refused by Baron's pool probe at 03:10 and 03:13 for exactly that, with main alone passing.
- How: tools/windows-test-times.js over the 12 "windows shard" logs of the last three green main Windows runs (50015437432, 50010531364, 50008173428; 162 to 386 PASS lines per shard). It writes the median seconds per file. 1097 files.
- Rejected: lowering the 80% floor (it is what makes both checks able to see anything); adding only the missing keys by hand (the medians would then mix old and new runs).
- Weakest premise: three runs is a small sample for a median; a stale table costs minutes, never a file (the tool's own header), so a rough median is fine.
- Data only: no code changes. engine/windows-tests-1777.test.js and tools.windows-test-times-9562.test.js pass (34 of 34).
- After CI (run 50021870911): tools.signin-dates-9977.test.js's privacy check (no file but the reader's own names it) found the table, which lists that test file by name. Decided: the table goes on that check's allowed list (Splinter's suggestion). Rejected: deleting the one key (Renet's suggestion, which also works today): the next rebuild would put it back and trip the check again. The table holds only test file names and seconds.
