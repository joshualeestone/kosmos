---
pre_challenge: true
method: challenge-loop
branch: pngtext-10784
diff_hash: f1a75beeff40790d6d319ad8f1d4cab8b90d99f80a0501626cd89b9af94f6b63
validation: passed (focused: 956 of 956 tests across 34 backup, scan, export and restore test files plus backupscan-10784; browser-check gate rc 0; surface gate rc 0; 2,413 real PNGs all taken on main and branch. No whole-suite local run, per Splinter 11-30; CI runs the suite)
subdir_audit: passed (no subdir CLAUDE.md changed)
timestamp: 2026-12-11T13:48:35Z
iterations: 9
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 9
**Converged:** No. Round 8 raised a BLOCKER (in round 7's own code), so round 9 ran under Splinter's rule that only
an open BLOCKER continues past round 8. Round 9 found no BLOCKER, so the loop stopped there. Round 9's fixes have a
test each that fails on the old code, and 3 of 3 mutants are killed, but no blind reviewer has read them.
**Reviewer models:** alternating Opus and Sonnet, one reviewer at a time.

Origin column: not looked up per finding, so every row counts as BRANCH, the fail-safe value.

### Per-iteration breakdown (details in .claude/plans/pngtext-10784.md, one section per round)

- **Round 1:** inflated text read with control bytes removed; a second deflate stream refused; other iTXt flags refused. FIXED (847c143004).
- **Round 2:** no code change. Trailing bytes naming zTXt or iTXt are refused on purpose. Documented (2870020751).
- **Round 3:** a PNG that passes for UTF-16 is still read as a PNG. FIXED (ed472295a8).
- **Round 4:** inflate once; no copy for the placeholder check. FIXED (119817da08).
- **Round 5:** text budget scales with the file (1 to 4 MB). FIXED (aae52a4684).
- **Round 6:** iCCP profile inflated and read; another PNG inside a chunk refused; raw deflate read. FIXED (13896b36c4, fcdaea63f9).
- **Round 7:** deflate form from the header; no IDAT exemption; hex raw profiles decoded; 7 of 7 mutants killed. FIXED (c471683890).
- **Round 8:** BLOCKER, a quadratic regex on a raw profile body (65 s on one file). FIXED (44dd7db45f), 2 of 2 mutants killed.
- **Round 9:** a PNG inside decoded data refused; placeholder check covers the profile. FIXED (fb2176028a), 3 of 3 mutants killed. Not reviewed blind.

### Known limits, decided and documented in the plan

- Plain-text long_token rule not applied to inflated text, as for plain tEXt on main.
- Profile views have no control-bytes-deleted view.
- Raw profiles decoded only in the ImageMagick and exiftool layout.
- A PNG at an offset inside another binary is not read by this reader.
- A raw-deflate stream can pass the zlib header test and be refused (safe direction).
- Timed tests allow 1.5 to 3 s for work that takes well under that here.
