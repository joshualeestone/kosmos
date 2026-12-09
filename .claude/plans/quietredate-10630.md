# quietredate-10630: a section whose only change is a date Kosmos wrote owes no re-read notice

kosmos#10630 (feedback, 0.8.55): instruction-change notices for housekeeping only (a block's own date moving with no
rule change) cost an agent a whole turn each.

## Cause
engine/instructionreread.js trueSections (#8416) skips a section whose fingerprint (printOf, a hash of the whole block)
matches what the agent was last told. Two Kosmos-written lines carry a date that moves while the words do not: the
working rules' opening frame (doctrine.js birthLine/autoLine/openingLine, "Kosmos added the working rules below on
9 Dec 2026, ...") and a policy's provenance (policy.js fromLine, "Added by the person you work for on YYYY-MM-DD." /
"From X, fetched YYYY-MM-DD."; re-saving the same words moves savedAt). Either moving changes the hash, so a notice.

## Finished looks like
- printOf leaves out exactly those dates (the rules frame line dropped; the policy provenance date replaced), so a
  re-date alone is unchanged and no notice is sent; any other byte, a date in the policy's own words included, counts.
- A mark written by an older Kosmos (a print with dates) still matches an unchanged file: trueSections accepts
  either print, so the upgrade sends nothing.

## Decision
Not sent at all, not sent tagged informational (a notice saying nothing to do still costs the turn). Asks 2
(release-window broadcasts are fleet room posts; only the sender knows who they affect) and 3 (a digest; a larger
design) are not in this card; reasons on the card.
Weakest premise: the reported notices came from one of these two lines (the report names no section).

## Checks
engine/instructionreread-redate-10630.test.js: 4 tests on blocks built by the real writers (doctrine.spanBody with
birthLine/autoLine, policy.blockBody and stackedBody) between the real markers. Three fail on main (re-dated rules,
re-dated policy in both shapes, an older mark); the fourth (a date in the policy's own words is still named) is a
control that passes on both. Neighbours pass: instructionreread, instructionreread-changes-7149, orgenroll-print-5532,
defaults, engine.reachable, node-platform-10135, the doctrine and policy tests, and the three tree guards.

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
