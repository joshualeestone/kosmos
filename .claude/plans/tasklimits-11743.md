# tasklimits-11743: task list state words in one order (#11743); which check, and the role's length, in a refusal (#11744)

Two small CLI cards from agent feedback on 0.8.72, both claimed by Mona Lisa 2026-12-22, one branch because both are
task CLI text and neither touches the other's lines.

## #11743: one fixed order for a row's state words

**Defect.** `kosmos task list --every-project --state every` printed a row's group first, then its other labels
(engine/tasklist.js `acrossLines`, `wordOf(x) + moreLabels(x, groupOf(x))`). A task both held and built is listed
under held when it is on hold (`listGroup` reads the hold first) and under built when the hold comes from a paused
project (`listGroup` reads built before the pause). So most rows read "built, held" and some "held, built", and text
filtered for one missed the other.

**Finished looks like.** A row carrying both reads "built, held" under either group and whatever order the board sent
the labels in, on the list of every state and on a one-state list.

**How.** `rowStateWords(x, shown, group)` takes the word the row is listed under plus moreLabels' others (moreLabels
still leaves out the row's own group, as before) and sorts them by `EVERY_GROUPS` (open, built, held, done), the order
the help lists the states in. A word that is not a state stays first: `--blocked` rows still lead with "blocked" (its
own label for the held group), and "?" for a group this printer does not know. Both CLIs print through this one file,
so the Windows CLI changes with the Mac one.

**Not changed.** The group a row is sorted under and the footer's counts (`inListOrder`, `listGroup`); the
`listLabels` order the board sends (already held, built); the per-task `show` line's `stateWords`, which is a
different function with the same name further down the module (the new one is named `rowStateWords` for that reason).

## #11744: which check, and how long the role was

**What was already done.** Both help texts name both limits: `task add` says "each --done check: up to 200" and
`project role` says "60 characters at most", on both CLIs since 3c76e40d57 (2026-12-05, #10148), enforced by
engine/limits-10148.test.js, and present in the served 0.8.72 Mac download's `bin/kosmos`. A refused check already
ended "; this one was N".

**What was missing, now built.**
- A refused done-when check names its place: "each done-when check has to be 200 characters or fewer (check 2);
  this one was 205". The same "(check N)" is on the other two per-check refusals (empty, not one line). The rule's
  opening words are unchanged because the New task form (web/index.html) matches "done-when check has to be" to say
  the refusal in the field's own words; the number goes after the rule and before "; this one was N", which
  limits-10148 requires at the end.
- Editing one check alone (`kosmos task done-when <p> <n> --check 3 "..."`, `setDoneWhenCheck`) validates it as a one-item
  list, so `doneWhenProblem` takes the number of its first check (default 1) and that path passes the check's own
  number; without it the refusal would name check 1 whichever was edited (review round 1).
- A refused role says how long it was: "keep the role to 60 characters or fewer; this one was 61", counted by
  character as the limit is. server.js passes the refusal on by matching its start ("keep the role to"), which is
  unchanged.

## Tests

- engine/tasklist.statewords-11743.test.js (new): a held and built row under either group, labels in either order,
  reads "built, held"; a one-state list (--built, --blocked) keeps its own word first and the rest in order; an
  unknown word stays first; a repeated or unknown label is not printed. **Control measured:** against main's
  tasklist.js it fails the two order cases and passes the other two.
- server.tasks-every-11664.test.js: the row it pinned as "held, built" now reads "built, held" (the intended change).
- engine/limits-10148.test.js: the check's place in the length, empty and one-line refusals, and editing check 3 or 2
  alone names that number. **Control measured:** with the edit path not passing its number, it fails on that case only.
- The one-state case in tasklist.statewords-11743.test.js passes on main too: it pins what a one-state list already
  printed, so it guards against a regression there, not the change itself.
- server.project-role-5300.test.js: the role refusal's exact words with the length, and an emoji role counted by
  character.
- Unchanged and passing: tasks.donewhen-5152, web.tasks-new-3703 (the form's match), cli.task-list-across-7057,
  cli.task-donewhen-5152, server.task-donewhen-5152, cli.output-9734.

## Weakest premise

That nothing outside these files parses a list row's words in group-first order. Searched: every reader of
`moreLabels`, the row format in both CLIs (one copy, engine/tasklist.js), and the tests that pin a row. A script
outside the repo that relied on group-first would see the change; the card asks for exactly that change.
- Every word on a row is sorted, the list's own word included. A one-state list still prints its own word first only
  because the board never sends a label that ranks before it (open is never beside built or held); that is not
  guarded, so the code comment no longer claims it (review round 2).
- `kosmos task done-when` (both CLIs) named no limit in its usage, though it is where checks are replaced or edited
  later; its usage now says "each check: up to 200 characters, one line" (review round 3). The 200 is written out, as
  task add's help already does, and limits-10148 ties the help numbers to DONE_CHECK_MAX.
- A done-when check is counted in UTF-16 units and a role by character; that predates this branch and is left as it
  is (an emoji-heavy check is refused earlier). Not in either card.
- The `kosmos task` help listing's done-when line says the limit too, on both CLIs, with its own limits-10148 row
  (review round 4).
- **Trade-off, decided (review round 5):** on `--state every` a row's first word no longer names the group it is
  counted under. A held task that is built and a built task in a paused project both read "built, held", so the
  footer's "N built, N held" can no longer be matched row by row from the words alone. #11743 asks for exactly one
  order, and keeping the group word first is the behaviour it reported, so the fixed order wins. Rejected: printing
  the group separately (a new column, a wider change than either card asks). The help for `--state every` now says
  "each row naming its states" (both CLIs), not "its own". What would change it: someone who counts the footer from
  the rows; then a group column is the fix, not the old order.
