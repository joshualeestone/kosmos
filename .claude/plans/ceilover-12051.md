# ceilover-12051: a reading past the last auto compaction point drops it (kosmos#12051)

## Finished looks like
An agent whose reading is past its transcript's last automatic compaction point reads against
limitFor's figure (called assumed), never Full from that point. Readings at or under the point
are unchanged.

## Change
- engine/status.js ceilingFor: drop the point on any reading above `pre` (was 1.25 times `pre`);
  COMPACT_OVERSHOOT removed. Under the point the ceiling is watched (assumed: false).
- engine/status.test.js: #11873 test gains a control at the point (100%), a case inside the old
  band (380K vs 350K reads 38% of 1M, assumed, point cleared), the card's own numbers
  (216,339 vs 201,491 reads 22%), dropped point stays dropped, a new compaction re-arms it.
  #11874's pastpoint case now expects 1M and not over the ceiling.

## Rejected
- Keep the point and cap the reading at 99%: still reads near Full and keeps auto-save
  prompting in its band, which is the harm the card names.
- Track the highest point seen: a bigger change, and still a guess about this climb.

## Weakest premise
Once a point is dropped, auto-save has no near ceiling for the rest of that climb, so an agent
whose compaction size grew gets no handoff prompt before it compacts. The card accepts that over
a false Full.
