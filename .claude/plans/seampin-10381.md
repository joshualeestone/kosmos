# kosmos#10381: the day usage cursor pinned whole transcripts

## Finished looks like
A cursor read keeps no buffer the size of the transcript it read: the 64-byte seam is a copy, not a view.

## Cause (measured on #10381)
`engine/usage.js` kept `Buffer.concat([seam, taken]).subarray(-64)`. A subarray is a view and keeps its whole parent alive; on a fresh cursor the parent is the whole day's transcript. On the fleet Mac (8 config roots sharing the projects) one `scanDayCursor(today)` kept 6,844 MiB of Buffers after GC; the live board held 6,724. With the copy: 1 MiB.

## Change
`Buffer.from(...)` around the seam in `engine/usage.js`, and the same shape in `engine/codexsession.js` and `engine/messages.js` (`Buffer.slice` is a view too). Behaviour is unchanged: the seam holds the same 64 bytes.

## Tests
- `engine/usage-seampin-10381.test.js`: a 23.7 MiB transcript read by a fresh cursor, then an append; Buffers kept after GC under 4 MiB. Mutant (the old line): red, "still holds 24.7 MiB".
- usage-cursor-5759 (the seam's rewrite detection), every usage, codexsession and messages test file, and the tree guards: pass.

## Not in this change
- A guard against the class (a long-lived `subarray`/`slice` of a large Buffer). The two sibling sites were found by grep for the seam shape only.
- Whether the codexsession and messages sites held memory on the fleet board: not measured; they only matter for Codex agents and for one tail respectively.

## Weakest premise
That the test's GC-based measure is stable on every runner: it gives the fix 4 MiB of slack against a 24 MiB signal.
