---
pre_challenge: true
method: challenge-loop
branch: boardmemline-10380
diff_hash: 3e7baa214a87c49e6f0a833d7b55872a20733f1ccfc6e554c5aaaba75fd96066
validation: render-heavy-9217 through tools/browser-checks.sh (the 12-07 shape, rss 410 and footprint 5530, says 5.4 GB); the 18 checks bc-pr-select picks, all pass at bd08eee80a; engine/selfmemory-10380 10 of 10 (a real footprint read on the Mac); server.test.js unread-fields test; server.status-boardmemory-10380 and server.boardmemory-boot-10380; engine.reachable 8 of 8; the 523 web.* and browser-checks root tests; surface gate passes
subdir_audit: passed
timestamp: 2026-12-09T22:32:56Z
iterations: 2
converged: true
---

#### Iteration 1 (Opus, blind, whole branch)
- [IMPORTANT, fixed] An rss threshold stays silent on the board the card is about: on 12-07 rss read 0.4 GiB while
  macOS's footprint was 5.4 GiB, because compressed pages are not resident.
- Fix: selfmemory reads /usr/bin/footprint -p <own pid> in the background, at most once a minute; the page uses
  max(rss, footprint). Measured on the fleet board: 474 MB, equal to top's MEM, in 0.02 s.
- New arms: a compressed board said by its footprint; a small footprint and rss show nothing.
- Checked fine: MiB units, the 1023/1024 edge, bad values hide the line, no other board's size, cost per poll.

#### Iteration 2 (Sonnet, blind, whole branch)
- CLEAN. execFile is async; one read in flight; busy cleared on every path; a hung tool dies at 5 s and reads null.
- parseFootprint matches the real tool's line and not the _peak line; decimals and KB, MB, GB.
- [NIT, accepted] A comma-grouped "1,896 MB" reads null, so the page falls back to rss: the behaviour before this branch.
- [NIT, accepted] A failed footprint read is not logged; the hourly line leaves the footprint off, which says the same.
- Follow-on: both server boardMemory tests pass; the boot test's regex is unanchored at its end.
- CI round: the real-footprint test no longer skips off a Mac (node-platform-10135 guard); named in its READ list.
