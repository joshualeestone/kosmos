---
pre_challenge: true
method: challenge-loop
branch: pdfbackup-10780
diff_hash: 691fa5d09c472dc85cdff76a20e08d4a7dc7d2f75ba57002d40bf52cd854a9cf
validation: passed (14:58 CST tools/pre-pr.sh: 612 test files and the gates, rc 0, after removing a PDF reason no released backup wrote (engine.reachable, which CI found and the focused runs had missed); rebased at 13:20 CST onto pngtext-10784 1e9a09e959 (main after #10816), clean, the branch's own lines identical before and after; clean focused rerun 13:23 CST: 281 of 281 across the 10 test files in the stack, and 1533 tests across 73 backup, scan, export, restore, masker and attachment files, 1523 pass, 10 skipped, 0 fail; earlier: stacked on pngtext-10784 at 11:00 CST, two conflicts in engine/backupscan.js resolved by hand, the PDF change identical line for line before and after; focused on the stack: 1061 of 1061 across the PDF, PNG and masker test files, run with the #10795 header edits also in the worktree, a strict superset, a clean rerun after 13:30 when the heavy slot is free again; before the stack: focused: 1021 of 1021 tests across 36 backup, scan, export and restore test files plus backuppdf-10780; browser-check gate rc 0; surface gate rc 0; 610 distinct real PDFs: 481 taken, 108 refused for a secret, 21 refused as unreadable, too big, damaged, embedded or encrypted, none over 3 s, and no file changed result between rounds 8, 9 and 10, nor after the redefinition rule. Reading side against poppler on the 481 taken: 376 match; in the other 105, 367 of 372 missing words are hyphens poppler drops and 5 are words it joins, no misread letter. No whole-suite local run, per Splinter 11-30; CI runs the suite; rebased onto main 4e40a130b5 after #10829 merged, no line of its own changed (only hunk positions); after the rebase its own 10 test files plus engine.reachable 255 of 255, the backup family 34 files 948 of 948)
subdir_audit: passed (no subdir CLAUDE.md changed)
timestamp: 2026-12-12T00:10:01Z
iterations: 10
converged: false
after_review: Renet read the round 10 fix (found the same-object case), then the redefinition rule once (clean, three small points taken)
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 10 blind reviews of the PDF slice (9917bc8bfb..HEAD), alternating Opus and Sonnet, one reviewer at a time.
The office slice below 9917bc8bfb has its own proof and review (officebackup-10780).

**Converged:** No, and it stops here by ruling. Splinter, 08:06: a BLOCKER is a key that gets through in a PDF an
ordinary program can write (Word, Pages, Chrome, LaTeX, Acrobat incl. saved changes and older page versions,
scanners, our own PDF maker); a file built by hand to fool the reader is a known limit; round 10 is the last unless
it finds an ordinary-file blocker. Round 10 found one (older page versions read through a reused font name). It is
fixed, with a test that fails on round 9's code and 4 of 4 mutants killed.

**After round 10 (Splinter: Renet reads the fix, not a round 11):** Renet found the same class again, a saved change
that writes the SAME font object number again (pypdf does). Splinter's rule went in: anything the text reading rests on
(font, encoding, ToUnicode, descriptor, descendant fonts and their array, a /Differences array, resources, font
dictionary objects) defined twice with different content refuses the file by name; no version is picked. Cost on the
610: no file changed result. Renet read those lines once: the rule does what it says; her three small points are taken
(c47c9fefd7, 46df061e51), each with a test that fails before and every mutant killed (7 and 5). converged stays false
because her last three points were not read again, by the agreed scope (one read, not a round).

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
- **After round 10:** Renet's same-object case: the redefinition rule (c47c9fefd7); her three points (46df061e51).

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
- A file where a font, its maps or its resources are written twice with different content (none among the 610).

### Final Ledger

| Round | Finding | Outcome |
|---|---|---|
| 1 to 3 | [WARNING] budgets, content no page draws, incremental updates, indirect lengths, ASCII85 bounds | FIXED 01ea88cf7b, 73203875c7, e74ecab4b0 |
| 4 | [NIT] two warnings left with reasons | documented a29481cc8f |
| 5 to 7 | [WARNING] font matching quadratic; RunLength; inline image filters; compressed files inside streams | FIXED 6f5659e6f5, 91bc053c7a, d2fa1f22bb |
| 8 | [BLOCKER] text with no BT or at a delimiter missed; two hangs | FIXED b6c6f19f5f |
| 9 | [BLOCKER] operand counts, q/Q and gs font state, EI inside image data, operand strings | FIXED 53cd2ac12d |
| 9 | [WARNING] built-in Type 1 encodings read as standard | FIXED 53cd2ac12d |
| 9 | [NIT] an xref pointing at an older definition | known limit |
| 10 | [BLOCKER] an older page version read through a reused font name | FIXED c8508dc24d |
| Renet | [BLOCKER] a saved change writing the same font object number again | FIXED c47c9fefd7 (Splinter's redefinition rule) |
| Renet | [NIT] descendant-font and Differences arrays; hashing every stream | FIXED 46df061e51 |
| 10 | [WARNING] C2PA attachments, flat images, slugs, old image filters refused | known costs (safe direction) |

### Stacked on #10784 (Splinter 10:52)

The branch sits on pngtext-10784 (itself on masker-10787) so its checks run while those wait in the pool. Two conflicts
in engine/backupscan.js: the imports (both kept) and binaryClean (the PNG block kept, with this branch's `kind`
parameter and media line applied). The PDF branch's own change to backupscan.js is identical line for line before and
after the stack (diff of the -U0 deltas: empty); no other file moved.
