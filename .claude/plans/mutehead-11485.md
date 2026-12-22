# mutehead-11485: the agent chat header with the mute bell (kosmos#11485 follow-up)

## Finished looks like

- render-convmode-5624 passes: C1 expects the mute bell (#d-mute) between the read-aloud toggle (#d-conv) and the
  search; C21 checks toggle to bell and bell to search on the search's line, each gap 24 px or less; C21b (375 px)
  checks the order toggle, bell, search, all on the search's line, and the search at least 120 px wide.
- On a touch phone at 375 px the toggle, the bell and the search stay on one line: the search's flex basis is 0, so it
  shrinks into what the two buttons leave instead of wrapping below them.
- render-dm-sideways-3969 passes: on a short sideways touch screen the bell steps aside with the toggle in the idle
  search row, as #5624 does for the toggle.

## Why

#11492 (on main 12-21 23:28) put the bell between the toggle and the search. The browser checks are path-filtered and
advisory on a PR, so these failed only after merge: on #11646's run (C1, C21, C21b) and locally (dm-sideways, 6 fails).
The 0.8.71 cut waits on this.

## Evidence

- C21b control: with #d-talk-search forced to 260 px wide (CI's fonts make it wider than this Mac's), main's rule
  gives {"dy":59,"before":false}, CI's exact failure; this branch keeps dy 0 and before true.
- render-convmode-5624 with the change: 32 pass, 0 fail (C1 and C21 fail on main on this Mac; C21b only with CI's
  wider fonts, hence the control above). C21b also asserts the search keeps at least 120 px (239 at 375).
- dm-sideways: 6 fails on main, 0 with the change; two new assertions pin the bell hiding in the idle row and coming
  back while a search filters (93 checks per engine; without the bell in the rule the hiding one fails 8 times).
- Each check the push gate named was run with the change (counts in the commit trailers; render-convmode-5624 in the iteration 4 commit's), except
  render-detail-signedout-8662, which needs a live board.

## Folded in: the title fix (titlebell-11485)

- render-titletrunc-9608 fails on main, with and without the mute bell: the bell's 34 px cuts a short name in the 440
  and 500 px desktop rows. Its fix (the search gives way to the magnifier) was built as titlebell-11485 and folded into
  this branch on Baron's word (m17725), so the pool takes one PR that can go green. Its plan is
  .claude/plans/titlebell-11485.md.

## Known limits

- On a short sideways phone with the search focused and empty, a tap on the bell blurs the field and the idle rule
  hides the bell before the tap ends, so the tap can land on nothing. Read-aloud has done the same there since #5624;
  the desktop row guard does not apply on the phone. Not tested by a tap.

- The zero basis has no floor of its own: below about 300 px wide the search would get narrow rather than wrap
  (C21b pins at least 120 px at 375).
- Muting is not offered in the idle sideways phone row (the toggle is not either); turning the phone upright shows it.
