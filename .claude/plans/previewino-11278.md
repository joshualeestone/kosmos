# kosmos preview --out: compare exact file ids (#11278)

On Windows `--out` could refuse a different file as "the PDF itself": `sameFile` in `engine/pdfpreview.js` compared ids as
numbers, and an NTFS id past 2^53 rounds. Same class as #7229, #9435 and #11057.

- Change: both stats are taken with `{ bigint: true }`. The comparison itself is unchanged: 0n is falsy as 0 is, and the
  size and time fallback compares bigints with bigints.
- Test: an injected colliding pair, so it fails on every platform without the fix, with a control where the ids are equal.
- Rejected: changing the other engine files that compare `.ino`. Each needs its own reading (some already use exact ids);
  this branch fixes the one CI showed.
- Weakest premise: the CI log does not print the ids, so the cause there is read from the code.
