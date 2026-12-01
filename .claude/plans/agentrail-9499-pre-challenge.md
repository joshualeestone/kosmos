---
pre_challenge: true
method: challenge-loop
branch: agentrail-9499
diff_hash: 0a680103c405aa819802431b317e785f6b00193d84bcab7f05d62f29986bc17c
validation: focused
subdir_audit: passed
timestamp: 2026-12-01T01:59:29Z
iterations: 2
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2
**Converged:** No (round 1: 1 BLOCKER, 4 MAJOR; round 2: 2 BLOCKERs, 0 MAJOR; all fixed. The fixes after round 2 were not reviewed again.)
**Asked (awaiting user):** 0

### Validation
- FOCUSED, not the whole suite (Splinter, 2026-11-30, #9486). A queued whole-suite run was withdrawn before it started.
- Hosted Macs, on e0f4bb614b (the code before it was squashed onto main with one conflict in tools/browser-checks.sh, both lines kept): every web.*.test.js, browser-checks*.test.js and server.test.js, 4,400 of 4,401 passed, 0 failed, as main's 4,400.
- Browser checks through CI's own driver: render-agent-rail-9499 (66/66 in an earlier run, all its later cases since), the two restated ones, and every check the surface gate names: 9 on e0f4bb614b, 12 on fac944f667 (after it: one new-look rule, a script guard, checks). main's page fails 20 of the new check's first 30.
- Both gates pass. subdir CLAUDE.md audit: passed.
- Not run: the rebuilt branch on main as a whole (CI does), a real touch tablet.

### Per-Iteration Breakdown

#### Iteration 1
- [BLOCKER] two existing checks pinned the old layout FIXED (restated with the reason)
- [MAJOR] Start, Sign in again and the state were hidden with nothing pointing at them FIXED (dot, name, state)
- [MAJOR] Settings' own list changed FIXED (rule deleted)
- [MAJOR] the memory ring kept its full size FIXED
- [MAJOR] several ways out left the panel open FIXED
- [MINOR] Back's name, the Escape key, focus, measurements, banners, swarm colour, test gaps FIXED

#### Iteration 2
- [BLOCKER] web.settings-width and web.agent-head-5551 pinned the markup FIXED
- [MINOR] swarm size on close, the dot's list, the state, colours, the new look, test gaps FIXED
