# untildone-10927: TextSizeUITests uses the shared untilDone

## Finished looks like
TextSizeUITests.swift has no private untilDone; its calls use ios/KosmosUITests/UntilDone.swift; the iPhone UI jobs
build and pass on the PR.

## Why
#10925 (text size test) and #10938 (#10927, the shared helper) each added an untilDone; both are merged and the two
are identical. Carried from #10938's review as "delete #10925's private copy once both merge".

## Change
Delete the private method (8 lines). No behaviour change.

## Verify
Blind review (round 1, nothing found). No local build (no simulator or swiftc on this Mac); the PR's iPhone UI jobs
build it once Baron labels it ui-ready.
