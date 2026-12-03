# ssanames-9794: agent names from the top 500 U.S. first names

Card: kosmos#9794 (Josh via Splinter, 2026-12-03 07:57). Inventory and the call: issuecomment-7380856533, corrected in issuecomment-7381025146.

## Finished looks like
- The pool (top 500 female and male names by total U.S. births, 2015 to 2024, SSA national data) is in the repo (`tools/names-us.json`) with its source, years and file checksums, and can be rebuilt (`tools/names-us.js`).
- The team screen's "Use short names" and "Another" suggest only pool names (never one on the pool's skip list), of the portrait's presentation where the catalogue gives one.
- Every prebuilt-team member in the catalogue (separate repo, branch ssanames-9794) has a pool name of the same presentation; roles, wording and structure unchanged.

## Decided
- No auto-filled name for a single new agent: the empty field is what an imported agent file or a role fills. The placeholder stays "Casey": it is an example in an empty field, not a suggestion (Casey is on the skip list only because a fleet agent has that name, and many tests use it as a sample agent).
- Names on the skip list (titles, brands, religious and virtue words, the fleet's agent names; tools/names-us.json "skip") are never suggested; a person can still type one.
- Nonbinary rows draw only from names in both lists (14 of 3 to 5 letters, skip list applied); two catalogue members use them and a team has at most six rows.

## Not in this branch
- App Store, Play and website screenshot names (docs/browser-checks/mobile-shots.js store/site sets) and the iPhone Debug design samples: a second piece, needs a simulator re-shoot.
- The setup guide stays "Josh".
