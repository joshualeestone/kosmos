# guidedsetup-10405: slice C of the marketplace, guided setup (kosmos#10405, child of #10403)

Routed by Splinter 2026-12-07 14:45 CST. Shape, measurement and the seam with April are on the card.

## Measured first

The three contributed teams' setup material (held privately on the fleet Mac; counts only): Accounts Payable about 54
single answers plus 3 tables, Sales Lead Generation about 37 plus 4 tables, Month-End Close 11 blanks. One flat list of
{key, ask, help, choices} covers single answers and pick-lists, not tables or that size. So most questions are asked
later, by the lead, in conversation.

## Seam, decided by April (format owner)

- Question fields `asked` ("now" or "later", absent = now), `optional` (absent = false), `default` (one line; one of
  the choices when there are choices). Builder refuses more than 8 now-questions and any ask or help that asks for a
  secret. MAX_SETUP 40 to 60. Builder half: kosmos-catalogue branch setupfields-10405 (after catalogue#16).
- Board: `workflowOf` copies the three fields. The asked step is its own screen; April's Add calls
  `guidedSetupOpen(teamKey, onBack)`.

## Built (this branch)

1. engine/teamseed.js: `workflowOf` carries asked/optional/default, takes 60. `specs()` takes optional `setup`
   answers, checks them against the team's questions (required now-answers, choices, one line, 500 chars, no unknown
   key), adds "Your setup" to the LEAD's brief only (with no project: "these lines are the only copy"), and returns
   the text of the team's answers file, setup-answers-<team>.md (one per team). No answers sent: specs byte for byte
   as before. An earlier file for the team is never overwritten; the brief then says so and asks the lead to check.
2. engine/projects.js `seedSetupAnswers` + server.js specs route: the file goes into the project folder on the making
   call only (never the name check), with the brief stub's no-clobber rule ('wx'). Never logged; the route's answer
   carries only team and specs.
3. web/index.html: the `cstep-guided` step (`guidedSetupOpen`), `openTeamCreate(key, opts)` holding the answers,
   `tcSpecs` sending them, Team step Back returning to the questions.
4. docs/browser-checks/render-guidedsetup-10405.js (chromium + webkit), wired; mobile-shots `guided-setup`.

## Weakest premise

That a lead reliably asks its later questions on its own. Checked only in the done-when walk with Josh.

## Done when (from the card)

With the switch on, adding a workflow team asks its questions, the made team's lead can state the answers back, a
team with no questions is made as today, and a browser check covers the asked step. Words shipped is not done.
