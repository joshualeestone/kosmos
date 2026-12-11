---
pre_challenge: true
method: challenge-loop
branch: pngtext-10784
diff_hash: bc9e04a9fbfc45396f1e9696a872ab07af17ed2162170646772fa7861ba44738
validation: passed (stacked on masker-10787 at 11:00 CST, one conflict in engine/backupscan.js resolved by hand (both sides kept: PLAIN mode and text views counting every rule); focused on the stack: 975 of 975 across the PNG and masker test files; before the stack: focused: 960 of 960 tests across 34 backup, scan, export and restore test files plus backupscan-10784; browser-check gate rc 0; surface gate rc 0; 2,412 of 2,413 real PNGs taken, the one refusal a LibreOffice background whose Source URL slug fires long_token. No whole-suite local run, per Splinter 11-30; CI runs the suite)
subdir_audit: passed (no subdir CLAUDE.md changed)
timestamp: 2026-12-11T17:45:00Z
iterations: 10
final_review: one blind round of everything since round 8 (Sonnet, Splinter 08:06 "exactly one"): no BLOCKER, no MAJOR; one MINOR fixed after it (keywords read as text, tested, 5 of 5 mutants killed), the rest recorded as known limits
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 10 (nine rounds, then one final review)
**Converged:** No. Round 8 raised a BLOCKER (in round 7's own code), so round 9 ran under Splinter's rule that only
an open BLOCKER continues past round 8. Round 9 found no BLOCKER, so the loop stopped there. Round 9's fixes have a
test each that fails on the old code, and 3 of 3 mutants are killed, and the final review below read them.
**Final review (round 10, Sonnet):** after Renet's attack and Splinter's ruling (text in a PNG gets every text rule;
deliberate hiding is a known limit), exactly one blind review of everything since round 8's fix. No BLOCKER, no MAJOR.
MINOR 1 (keywords) was fixed after it and is not itself reviewed; MINORs 2 to 4 and the NIT are known limits or costs in
the plan. converged stays false because the last fix had no review after it, not because a finding is open.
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
- **Round 9:** a PNG inside decoded data refused; placeholder check covers the profile. FIXED (fb2176028a), 3 of 3 mutants killed.
- **Renet's attack:** a random-run key in PNG text was taken (the image exemption). FIXED (ddc2752097): text views count every rule; H3 trailer check reads headers only. 8 of 8 mutants killed.
- **Round 10 (final review):** MINOR keywords FIXED (fe9ef3e9b4); after-IEND tEXt, eXIf and the XMP thumbnail cost recorded.

### Known limits, decided and documented in the plan

- Deliberate hiding (Splinter 08:06): a key deflated into a private chunk, eXIf, an extra IDAT or an APNG frame, a blob after IEND with no chunk header, an uncompressed tEXt after IEND, or a deflated stream inside a tEXt body. A key with a named shape is still found in the raw bytes.
- eXIf keeps the image exemption for the random-run rule, as a .jpg's EXIF does on main.
- An Adobe XMP packet with a base64 thumbnail in plain iTXt refuses the picture (none among the 2,413 here).
- Profile views have no control-bytes-deleted view.
- Raw profiles decoded only in the ImageMagick and exiftool layout.
- A PNG at an offset inside another binary is not read by this reader.
- A raw-deflate stream can pass the zlib header test and be refused (safe direction).
- Timed tests allow 1.5 to 3 s for work that takes well under that here.

### Final Ledger

| Round | Finding | Outcome |
|---|---|---|
| 1 | [WARNING] inflated text kept control bytes; a second deflate stream; other iTXt flags | FIXED 847c143004 |
| 2 | [NIT] trailing bytes naming zTXt or iTXt refused | kept on purpose, documented 2870020751 |
| 3 | [WARNING] a PNG that passes for UTF-16 was read as text, not as a PNG | FIXED ed472295a8 |
| 4 | [NIT] inflate once; no copy for the placeholder check | FIXED 119817da08 |
| 5 | [WARNING] a fixed text budget | FIXED aae52a4684 (scales with the file, 1 to 4 MB) |
| 6 | [WARNING] the iCCP profile not read; another PNG inside a chunk; raw deflate | FIXED 13896b36c4, fcdaea63f9 |
| 7 | [WARNING] deflate form, IDAT exemption, hex raw profiles | FIXED c471683890 |
| 8 | [BLOCKER] a quadratic regex on a raw profile body (65 s on one file) | FIXED 44dd7db45f |
| 9 | [WARNING] a PNG inside decoded data; the placeholder check missed the profile | FIXED fb2176028a |
| Renet | [BLOCKER] a random-run key in PNG text taken under the image exemption | FIXED ddc2752097 |
| 10 | No issues found at BLOCKER or WARNING level | |
| 10 | [NIT] a key in a keyword or translated keyword read only in the raw bytes | FIXED fe9ef3e9b4; Renet read it clean |
| 10 | [NIT] tEXt after IEND, eXIf, an XMP thumbnail | known limits and cost |

### Stacked on #10787 (Splinter 10:52)

The branch now sits on masker-10787 so its checks run while #10787 waits in the pool. One conflict, in the loop over
views in engine/backupscan.js: the masker passes `PLAIN` to `mask`, this branch counts every rule on text views; both
kept. A .txt in the backup reads under PLAIN too, so PNG text still gets every rule a .txt gets. Focused set on the
stack (PNG and masker files together): 975 of 975.

### Rebased onto main after #10816 merged (11:45 CST)

The masker's commits are on main now and were skipped. This branch's own change is identical line for line before and
after the rebase (the -U0 deltas compared: no difference).
