# kosmos#10381: the day usage cursor pinned whole transcripts

## Finished looks like
A cursor read keeps no buffer the size of the transcript it read: the seam (64 bytes in usage.js, 256 in codexsession.js) is copied, not a view.

## Cause (measured on #10381)
`engine/usage.js` kept `Buffer.concat([seam, taken]).subarray(-64)`. A subarray is a view and keeps its whole parent alive; on a fresh cursor the parent is the whole day's transcript. On the fleet Mac (8 config roots sharing the projects) one `scanDayCursor(today)` kept 6,844 MiB of Buffers after GC; the live board held 6,724. With the copy: 1 MiB.

## Change
`Buffer.from(...)` around the seam in `engine/usage.js`, and the same shape in `engine/codexsession.js` and `engine/messages.js` (`Buffer.slice` is a view too). Behaviour is unchanged: the seam holds the same 64 bytes.

## Tests
- `engine/usage-seampin-10381.test.js`: a 23.7 MiB transcript read by a fresh cursor, then a 7 MiB append read in place; Buffers kept after GC under 4 MiB each time. A source pin requires all three stored seams to be wrapped in Buffer.from (the codexsession and messages seams have no behavioural test). Mutants: the old usage line is red in both behavioural tests and the pin; reverting either sibling line is red in the pin.
- usage-cursor-5759 (the seam's rewrite detection), every usage, codexsession and messages test file, and the tree guards: pass.

## Not in this change
- `cache.fragment = tail.slice(...)` in messages.js and codexsession.js keeps a sliced string when a file ends mid-line; round 1 measured a sliced string keeping 0.0 MiB of a 24 MB parent on this runtime, so it is left.
- The source pin sees single-line `.seam = Buffer.concat(` assignments in engine/*.js only.
- A guard against the class (a long-lived `subarray`/`slice` of a large Buffer). The two sibling sites were found by grep for the seam shape only.
- Whether the codexsession and messages sites held memory on the fleet board: not measured; they only matter for Codex agents and for one tail respectively.

## Weakest premise
That the test's GC-based measure is stable on every runner: it gives the fix 4 MiB of slack against a 24 MiB signal.

## Review
- Round 1 (Opus): no blocker. Should-fix: the append test could not fail (small append), the sibling sites had no test. Fixed: a 7 MiB append, and a source pin over the three seams. Minor taken: comment wording, plan seam sizes. Minor not taken: Buffer.from under 4 KiB takes its copy from Node's 8 KiB pool (bounded, small); test 2 depends on test 1's cursor (sequential in node:test, said in its title).
- Round 2 (Sonnet): no blocker. Should-fix: the append test was still vacuous (its baseline already counted test 1's pin). Fixed: a small append resets the pin before the baseline. Minor not taken: the pin's single-line scope and its count of 3 (said in the plan).

## Branch
The same commits as seampin-10381 (#10383), carried to this branch because #10383's CI runs were stuck behind two outage-born runs holding its concurrency group.
