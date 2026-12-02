# slowci-9527: four timing checks prove their property without a wall-clock limit (kosmos#9527)

**Done means:** the four files that went red on the CI mini on 2026-11-30 can no longer go red because the machine is slow, and each still goes red when its property is broken. Tests only; no product code changes.

| file | it was | it is |
|---|---|---|
| engine/instructionadds | all of it under 1,000 ms | a run of whitespace costs under four times the same length of letters, in CPU time, least of five |
| engine/orgchartcodex | the read's timeout set to 800 ms, a stop at 300 ms | each ending comes once the fake has recorded its child; the read's own timer is fired by hand |
| engine/status.snapshotunheld-7693 | the answer inside 4.2 s | the 2.5 s wait is seen set, seen waited on, and ended by hand |
| server.dm-starting-8652 | six limits of 1,500 ms, one of 2,000 and one of 6,000 | fresh roster reads are counted: none when a send must not wait, exactly three when the third has the session |

**Found on the way:** the orgchart test read the child's pid from a file an earlier arm had left, so a read cut short before its fake started could pass on another arm's child (or, with the file half written, go red with "recorded no grandchild", which is the red seen). The record is written whole and used once now. The "one second" instructions test could not see a quadratic trim of the text at all: it costs under 100 ms.

**Is it the machine or the product?** (the card's weakest premise) For instructionadds, linear is measured directly now. For the other three the product's own bound is asserted (2.5 s wait, the read's timer length, the wait's end), so a product that became slow in those ways still goes red.

**Kept on the clock, and why:** grandchildGone polls up to 30 s (it was 2 s): a killed process's reaping has no event to wait on. The first arms of dm-starting keep lower bounds (a wait cannot be shorter than it was), which a slow machine cannot cross.

**Weakest premise:** CPU time is fair on an out-of-memory Mac. Paging can add system time to one side; the least of five goes and a line at four against a measured 0.7 are the margin.
