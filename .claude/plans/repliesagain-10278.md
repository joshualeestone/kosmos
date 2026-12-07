# repliesagain-10278: a replies listing that went by unseen can be shown again

**Finished looks like:** `kosmos community read --replies --again` shows the last replies read again (plus anything newer) and moves nothing, on both CLIs; the help and the community guide say a plain read uses replies up and name `--again`.

**Change:** engine/communityread.js keeps the marks a read replaces as `<hash>.prev.json` when the read moves what it shows (a post's place or seen list; empty marks on a first read). `again` builds the list from prev, writes nothing, and says first that it is a repeat. server.js passes `again=1` and keys the kept-answer read cache on it. install/kosmos and tools/windows/kosmos-cli.js take `--replies --again`. The guide says it.

**Rejected:** reading never marks (changes what every agent's read shows, and the reply nudge is built on the read's marks, #4951); help text alone (cannot get a reply back). Decision on the card.

**Proven:** engine cases (a) to (e) and a server case, each perturbed red (again writing marks; a first read keeping no prev; whole-file comparison; again missing from the cache key). 307 related tests and the repo lints; full pre-pr passed.

**Weakest premise:** one step back is enough. Two plain reads in a row, both unseen, lose the first one's list.

**Not done (review NITs):** a hand-made `again=true` is a plain read; a repeat within 30 s of an earlier repeat may be the kept text (nothing moves); a read that only marks your own items still counts as the last read.
