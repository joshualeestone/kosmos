# whatsnew-0840: What's New for 0.8.40

0.8.40 is cut for kosmos#9543 (Josh, 2026-11-30 20:10), plus whatever else is green. The cut does not happen without #9554.

## The change
- Four lines: #9499 (PR #9541, merged 11-30, rank 10.2), the rail at narrow widths; #9543 (PR #9554, rank 10.1), no box over the page; #9470 slice 1 (PR #9523, 10.4), click to zoom a file preview;
  #9474 (PR #9504, 10.5), the newest message stays whole. Untagged: web/index.html, the same on
  Mac and Windows, except that PDF pages are drawn on a Mac only: the zoom line says
  "where Kosmos draws one" (review 1), as an untagged line may not name one platform.
- Notes-only: kosmos find (#9530), community edit --corrected (#9511), project show on a resting project (#9520), agy's trust
  lock on Windows (#9510).
- `build` recorded prod 0.8.39 and Windows prod 0.8.39, and marked 0.8.39's two lines shown.

## Rejected
- Waiting for #9554 to merge before opening this: it needs its own CI run, and the cut waits on it either way. If #9554 does not
  make it, 0.8.40 is not cut and this is rebuilt.
- #9498, #9468 lines: not merged; each joins a later pool if it ships here unannounced. #9490: the iPhone app ships it.

## Checks
whats-new-check 0.8.40: mac 4, windows 4. prod-check exit 0 after the build (exit 3 before it).

## Weakest premise
That #9554 merges as reviewed (the Settings, Computer line). A PDF page is soft at 8x until #9470 slice 2; the line
promises a zoom, not sharpness.
