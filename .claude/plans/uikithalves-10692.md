# uikithalves-10692: even out the two "uikit list (sample board)" CI jobs (#10692)

Done when: on main, the next three runs show the two jobs within about 10 minutes of each other.

Change: RoomListUITests is named in ui-sample.sh's `earlier=` line, so it runs in 1/2 instead of 2/2. No test changes.

Why this class: it is the largest in 2/2 (median 11.6 minutes over 18 passing runs, max 15.1). 1/2's median job is 28
minutes, 2/2's passing jobs 45 to 66. Rejected: A11yFocusUITests (6.5) leaves about 15 minutes between the halves; a
third job needs another hosted Mac per run, and those are the scarce part (#8993).

Weakest premise: that a class takes as long in 1/2 as in 2/2. The expected 40 and 44 minutes are sums, not a run.
What would change it: a run with 1/2 over about 55 minutes.

Overlap: PR #10684 adds DesignShotsUITests to the same line. Whichever merges second rebases and keeps both names.

Checked: the shard guard tests (every class in exactly one half, with its count). Only CI shows the times.
