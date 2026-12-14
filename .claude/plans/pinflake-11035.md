# pinflake-11035: a same-millisecond tie in server.room-pins-11035.test.js (kosmos#11035)

## The flake
Review 3's test called setPin for by-person and then by-agent with no time. When both land in the same millisecond,
setAt ties and pinsFor breaks the tie by kind, so by-agent lists first. The test splits the pinned head on the
by-agent line and expects the person's pin in front, so the person part is left as only the header. Seen on Linux CI by
Angel (#11056, job 151338989365) and on PR #11052's node linux 1/3.

## The change
The two calls get explicit times, the person's first (pinAt, pinAt + 1). The order the product prints is unchanged:
pins list by when they were set, and the test now sets them in a known order.

## Control
Both at pinAt (a forced tie): the test fails 3 runs out of 3. With pinAt + 1 it passes.

## Not changed
pinsFor's tie-break by kind is the product's documented order for pins set in the same instant; nothing outside this
test depends on a tie.
