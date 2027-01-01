---
pre_challenge: true
method: challenge-loop
branch: wnpool-0886
diff_hash: 2992bfe333f2e5b54159fc94169b746950c4d11c5057255d00144400a835fd82
validation: passed (yarn test:pre-pr PASSED (80 test files and the gates), rc 0, 19:36 CST, on 1c5495c615)
subdir_audit: passed (no subdir CLAUDE.md in the diff)
timestamp: 2027-01-01T01:37:49Z
iterations: 2
converged: true
---

# wnpool-0886: challenge-loop proof

## Iteration 1 (sonnet, blind): 0 BLOCKER, 1 WARNING, 0 CONVENTION, 1 NIT

Findings:
- [WARNING] lastProdWin stayed 0.8.84 (release/whats-new-pool.json:6497) while latest-win.json already named 0.8.85:
  Windows was promoted at 19:25:58 CST, three seconds after the first build ran, and the message said Windows still
  served 0.8.84. Fixed: rebuilt from origin/main's pool file with `node tools/whats-new-pool.js build 0.8.86`, which
  now writes lastProd and lastProdWin 0.8.85; the message now names Windows.
- [NIT] the message said no note was stamped because no window showed; stamps do not depend on the window
  (stampShipped, tools/whats-new-pool.js:338, :403). Fixed: it now says every note the build carried already has
  its stamp, and that the missing window is why nothing is marked shown.

## Iteration 2 (opus, blind): 0 BLOCKER, 0 WARNING, 0 CONVENTION, 2 NIT. Converged.

Findings:
- [NIT] Linux's pointer was last modified at 19:25 CST, not 19:24. Fixed: the message gives Mac 19:24, Linux and
  Windows 19:25.
- [NIT] latest-win.json's Last-Modified is three seconds after the commit time, so the quoted Windows time cannot be
  confirmed to the second. The version it names is 0.8.85, so the record stands; the time is kept at the minute.

What the reviewer checked, each with no finding:
- A replay of `build 0.8.86` on a clone of the parent, against live prod, exits 3 ("no highlight for mac") and writes a
  diff byte-identical to this commit's (lastProd at :2 and lastProdWin at :6497).
- All three prod pointers name 0.8.85; the Windows manifest names app commit ed7ba2c18d, dirty false.
- web/whats-new.json at ed7ba2c18d is the 0.8.83 list, so 0.8.85 showed no window.
- The Mac build carried 436 notes and Windows 406; none lacks its shipped stamp.
- docs/releasing.md:46-61 is followed; the Browser-check trailer is accurate; merge-tree with origin/main is clean.

## Final ledger
0 [BLOCKER], 1 [WARNING] fixed, 0 [CONVENTION]; 3 [NIT] fixed or answered. Converged at iteration 2.

Validation: yarn test:pre-pr PASSED (80 test files and the gates), rc 0, 19:36 CST, run on 1c5495c615.
