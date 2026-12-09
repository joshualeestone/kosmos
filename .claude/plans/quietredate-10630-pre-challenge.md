---
pre_challenge: true
method: challenge-loop
branch: quietredate-10630
diff_hash: 2bac8e5ce85abd7c81a6b57f45f0b8e99ae1063ef8c4efd6400e7494044f8c98
validation: engine/instructionreread-redate-10630 6/6 (three fail on main: re-dated rules, re-dated policy in both shapes, an older mark; three controls); instructionreread 39, instructionreread-changes-7149 64, orgenroll-print-5532 13, engine.reachable 8, the doctrine tests, node-platform-10135, fixture-discipline, no-brand-refs, no-name-refs all green
subdir_audit: passed
timestamp: 2026-12-09T23:46:37Z
iterations: 2
converged: true
---

#### Iteration 1 (Opus, blind, whole branch)
- [IMPORTANT, fixed] The rules filter dropped every line starting with the frame prefix, so words a person typed into
  that comment (doctrine.js FRAME_TAILS / isKosmosFrame exist for exactly that) went unnamed. Now a frame line is
  masked only when doctrine.isKosmosFrame says Kosmos wrote it word for word but its date (newly exported); any other
  line counts. Kosmos's own wording changes between frames (birth to refresh) stay masked.
- [IMPORTANT, fixed] The policy regex ran over the whole block, so a provenance-shaped line in the policy's own words
  had its date masked. Now only the first non-empty line under a ## or ### heading is masked: the provenance line in
  both blockBody and stackedBody.
- Checked fine: the regex matches every real fromLine output (continuation, unknown date, commas, a source containing
  "fetched", the undated company line); CRLF; the heading fallback; the older-mark fallback cannot hide a change and
  markRead writes the new prints; no other section writes a computed date (projects blockBody's until is a stored ISO
  date, you, reports, connections, dmfiles, communityblock, personlanguage, messages); nothing else reads printOf or
  the marks file.
- [NIT, accepted] When a real change elsewhere is noticed, the changes file can still quote a re-dated line (the saved
  copy keeps the old date); it sends no notice by itself.
- Tests: two review tests added (typed words in the frame; a provenance-shaped policy line, both shapes). 6/6, with
  instructionreread, changes-7149, orgenroll-print-5532, engine.reachable and the doctrine tests green.

#### Iteration 2 (Sonnet, blind, whole branch)
- CLEAN. Round 1's fixes are real: a rules line is masked only when isKosmosFrame accepts it (person's words in the
  comment still count); only the first non-empty line under a ## or ### heading is masked in a policy, and its regex
  keeps the source, so pasted-to-URL, heading or name changes and a policy added or removed all still show.
- Housekeeping covered: birthLine, autoLine and openingLine all use FRAME_TAILS; the company line has no date.
- The lazy require has no cycle (instructionreread is required lazily by remove, projects, create, delete-leftover)
  and is cached; a failure falls back to counting every line.
- isKosmosFrame's export is used, so engine.reachable needs no entry (8/8).
- [NIT, accepted] person policy text with its own ## or ### heading directly followed by an exact provenance-shaped
  line would have that date masked: negligible.
- The card matches the code.
