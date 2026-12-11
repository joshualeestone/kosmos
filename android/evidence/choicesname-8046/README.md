# TalkBack names a permission's other choices "Other choices" (#10329 review follow-up)

Taken 2026-12-07 09:0x CST at 4d8eba7f43 (the last code change) on a read-only boot of the `moto-g-play-2024-api35` AVD
(Android 15; port 5590), through tools/queued-heavy.sh, from the debug-only `ChatFixtureActivity` (`--es show permission`
and `--es show question`). Each shot has its layout dump beside it (.xml). No crash in the log.

| Shot | What the dump shows |
|---|---|
| perm-closed | Show details closed: no "Other choices" node |
| perm-open | Show details open: a leaf node with content-desc "Other choices", then the option "2 Yes, and don't ask again this session" as the next spoken node |
| question | a question's buttons: no "Other choices" node |
| large-perm-open | 1.5x text: the same leaf, full width, then the option |

Observed, not explained: at the default text size the label leaf's bounds are 12 x 2 px at the option's right edge
([547,1366][559,1368]); at 1.5x it is full width. It is non-empty, so TalkBack can focus it; its focus box is small.

Not run: TalkBack switched on (the stop is read from Compose 1.7.3's isScreenReaderFocusable, for an unmerged leaf with
words, and from this dump).
