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
