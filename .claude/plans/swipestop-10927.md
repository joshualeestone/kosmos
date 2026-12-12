# swipestop-10927: iPhone UI-test loops stop at the first yes (kosmos#10927)

Finished means: no `for _ in 0..<n where cond` loop is left in ios/KosmosUITests outside TextSizeUITests.swift (#10925's), each one asks the simulator its condition only until it is true, and the iPhone UI run is green with what each test asserts unchanged.

Change: ios/KosmosUITests/UntilDone.swift (untilDone, same signature as #10925's private copy) and the 63 loops rewritten as `untilDone(n, { done }) { step }`, done being the exact negation of the old where-condition. A script did the rewrite; every added line is a rewritten loop header and nothing else.

Kept on purpose: the old loop stepped again if the condition went back to false after being true (named in #10925's review). The two frame-position loops (every, why) are the only non-monotone ones; the assert after each loop still catches a row out of place.

After #10925 merges: delete its private untilDone in TextSizeUITests.swift (the shared one is identical).

Order: PR opens after #10925's own iPhone run is green, as the card asks.
