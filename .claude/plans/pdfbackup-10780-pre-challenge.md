---
pre_challenge: true
method: challenge-loop
branch: pdfbackup-10780
diff_hash: c56bfc97c94db4133218f38c0acc1b77efdd38de00c6a60e86c78ef556cb5239
validation: passed (focused: 1020 of 1020 tests across 36 backup, scan, export and restore test files plus backuppdf-10780; browser-check gate rc 0; surface gate rc 0; 610 distinct real PDFs: 481 taken, 108 refused for a secret, 21 refused as unreadable, too big, damaged, embedded or encrypted, none over 3 s, and no file changed result between rounds 8, 9 and 10. Reading side against poppler on the 481 taken: 376 match; in the other 105, 367 of 372 missing words are hyphens poppler drops and 5 are words it joins, no misread letter. No whole-suite local run, per Splinter 11-30; CI runs the suite)
subdir_audit: passed (no subdir CLAUDE.md changed)
timestamp: 2026-12-11T15:13:38Z
iterations: 10
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 10 blind reviews of the PDF slice (9917bc8bfb..HEAD), alternating Opus and Sonnet, one reviewer at a time.
The office slice below 9917bc8bfb has its own proof and review (officebackup-10780).

**Converged:** No, and it stops here by ruling. Splinter, 08:06: a BLOCKER is a key that gets through in a PDF an
ordinary program can write (Word, Pages, Chrome, LaTeX, Acrobat incl. saved changes and older page versions,
scanners, our own PDF maker); a file built by hand to fool the reader is a known limit; round 10 is the last unless
it finds an ordinary-file blocker. Round 10 found one (older page versions read through a reused font name). It is
fixed, with a test that fails on round 9's code and 4 of 4 mutants killed, and no reviewer has read the fix.
converged stays false for that reason.

Origin column: not looked up per finding, so every row counts as BRANCH, the fail-safe value.

### Per-iteration breakdown (details in .claude/plans/pdfbackup-10780.md, one section per round)

- **Rounds 1 to 7:** budgets, content no page draws, incremental updates, indirect lengths, ASCII85 and RunLength
  bounds, font matching in linear time, inline image filters, compressed files inside streams. FIXED (01ea88cf7b to
  d2fa1f22bb); round 4 changed no code.
- **Round 8 (Sonnet):** BLOCKER, text with no BT or at a delimiter was missed; two hangs. FIXED (b6c6f19f5f), 10 of 10
  mutants killed.
- **Round 9 (Opus):** four BLOCKERs of one class (operand counts, font state across q/Q and gs, EI inside image data,
  operand strings) and a MAJOR (built-in Type 1 encodings). FIXED (53cd2ac12d), 9 of 9 mutants killed. The xref finding
  is a known limit.
- **Round 10 (Sonnet), the last:** BLOCKER, older page versions read through a reused font name. FIXED (c8508dc24d).
  Its false refusals are known costs.

### Known limits (files built by hand), in the plan and on the card

1. A PDF whose header is not at byte 0 (#10795).
2. An xref that points at an older definition than the last one in the file.
3. A form with no resources of its own, drawn under fonts with the same names and different maps.
4. A ToUnicode map that says something other than the glyphs drawn.
5. A stream typed as an image that holds text (read under every rule but the random-run one).
6. An XMP thumbnail whose bytes begin like a JPEG gets the JPEG allowance.
7. A string in an inline image's dictionary is read only as written.

### Known costs (ordinary files refused; each refused PDF is named to the person)

- A PDF with a C2PA Content Credentials attachment (refused as holding another file).
- A small PDF with a large flat image past the decode limit (too big).
- Long contract addresses, slugs and some URLs fire the random-run rule, as in a .txt file (#10787).
- CCITT, JBIG2 and LZW images, and fonts with a built-in encoding and no ToUnicode map (unreadable).
