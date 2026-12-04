---
pre_challenge: true
method: challenge-loop
branch: roomconn-9837
diff_hash: f178a40e631f1d16d197b543ab128fd7d4b067d7ff01261a58b02f0d39868a48
validation: passed
subdir_audit: passed
timestamp: 2026-12-04T03:17:46Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes. Round 3 found nothing above MINOR.
**Fixed:** all four MAJOR findings of round 1, the one MAJOR of round 2, and the minors listed as fixed below.

Final validation, through queued-heavy, on 6dba0199e0: green. Page checks (the new one, 84 assertions, and four that read the project page), eight design shots with nothing flagged, and the validation helper (596 test files, 6,009 passed, 0 failed; CI runs the rest).

After CI: the first full CI run on this branch was red on a page check I had not run locally, `render-addmem-flash-2429`:
it reported the 404 the project page now gets when it asks what a room can reach for a project that exists in the
page only. Its 404 filter had never matched Chromium's wording; fixed in the check, no product change. Validated
again on 748ffd32d9 (the head adds only this proof): six page checks with that one among them, the validation helper,
596 test files, 6,009 passed, 0 failed. No review round read that one-line change to a check.

### Per-Iteration Breakdown

#### Iteration 1
**New findings:** 4 MAJOR, 4 MINOR, 1 NIT
- MAJOR: a Codex or vendor agent was called "its own Claude account" --> FIXED: the words say only what the reach
  answer says
- MAJOR: "none connected" was said of GitHub and Vercel when only their own tool showed no sign-in --> FIXED: named
  apart as "Kosmos cannot tell without asking the service"
- MAJOR: the member lines named no connector, so the card's own check was unmet --> FIXED: a Claude member carries the
  names its Claude folder loads; the check is tested on that read, with its control
- MAJOR: nothing tested the route's glue --> FIXED: one function, tested with the board's own reads, and a pin that
  the route hands it to the overview
- MINOR: one working action marked a whole service as found working --> FIXED: every action that member recorded
- MINOR: an untested branch for a stranger's pane, redundant with the server --> FIXED: removed
- MINOR: the page asked the route once a minute with no limit on the wait --> FIXED: five minutes, fifteen seconds
- MINOR: an unknown word in the answer could throw --> FIXED
- NIT: the section shared the federation section's class and focus rule --> FIXED: its own class

#### Iteration 2
**New findings:** 1 MAJOR, 7 MINOR, 3 NIT
- MAJOR: a plugin or MCP server "name" could be a path, a URL with a password or a token --> FIXED: only a plain name
  is shown; anything else is counted
- MINOR: names past the cap of 40 were dropped in silence --> FIXED: counted
- MINOR: a long outside service lost its "(outside Kosmos)" mark --> FIXED
- MINOR: a Codex agent on the default Codex home reads "not known" --> NOT CHANGED: the board has no account row for
  it; the sentence printed is true; recorded in the plan
- MINOR: two folder branches had no test --> FIXED: both tested, and a mutation of each turns a test red
- MINOR: "added under Settings, Connections" was wrong for a plugin --> FIXED
- MINOR: every member would ask the room the same question --> FIXED: only if nobody has asked yet
- MINOR: no unit test drives the page's loader --> LEFT: the page check drives it (a late answer, an older board, one
  ask per project)
- NIT: stale "once a minute" comments --> FIXED
- NIT: bidi characters in a name --> FIXED for found names; plugin names take plain characters only
- NIT: the route pin cannot see the overview ignoring its option --> LEFT: the engine test covers that side

#### Iteration 3
**New findings:** nothing above MINOR
- MINOR: a token made of plain characters alone would be shown --> FIXED: a name the diagnostics redactor would
  change is counted, never shown (the bar connfound already sets)
- MINOR: a found service's name is an agent's free text, and can be a sentence --> LEFT: a connfound gap that predates
  this branch; every agent already sees these names; recorded in the plan
- NIT: two spellings of one name undercounted "more" by one --> FIXED
- NIT: the page trusts its own board's filtered answer --> LEFT: it reads only its own board and escapes every name
- NIT: a project-level .mcp.json is not read --> LEFT: the sentence is about the Claude folder; recorded in the plan

### After the loop: two asks answered, no new review round

Neither changed what the three rounds reviewed in the engine or the server; both are recorded here so the proof
names everything on the branch.

- **Design review (Mona Lisa, seven rulings, nothing blocking):** the page section was relaid: the app's chevron on
  the closed line, each finding on its own line, the caveat and the not-listed paragraph as smaller notes, shorter
  member lines with the answer first, one line when every member has the same answer. The page check caught one miss
  of mine in that pass (the notes drew at a finding's size, because `.panel p` outranks a bare class); fixed and
  pinned, and the check was red on it before the fix. She passed the design at 820750beac and asked for the 12px note
  colour to be measured against the card (4.5 to 1 or better): the page check now reads the drawn ink and card in
  light and dark and computes it, with a control that the measure can fail.
- **Who can read the names (Splinter, before merge):** measured by `server.room-connections-outside-9837.test.js`.
  A member on this computer reads them with its own token (control). No credential, or a token this board did not
  mint, is refused. Everything this board writes to a shared room is a post of from, kind and text; an outside post
  asking for the list, and events the board does not know, make it write nothing. The member's instruction block
  holds none of the names. A mutation that adds the list to the outgoing post turns the test red. Not measured: a
  real second board, and the relay itself (another repository).
