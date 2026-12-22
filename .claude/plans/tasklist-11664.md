# tasklist-11664: the cross-project task list reads every state, says what a filtered list leaves out, and shows every label

Card: kosmos#11664 (from feedback, 0.8.70). Claimed by Renet Tilley 2026-12-21.

## Why

`kosmos task list --all` and `--every-project` read one state (open unless `--blocked`, `--built`, `--stale` or
`--state` names another). Nothing on the list says the other states were left out, so an agent used the footer
("3 open tasks across 2 projects.") as a total of tasks and drew a wrong conclusion about held ones. Finished tasks
cannot be listed across projects at all, and a task both held and built shows only "held".

## What the board already does

`/api/tasks?all=1&order=state` with no `state` returns every group in list order (open, built, held, done):
`tasks.inListOrder(scoped, null, readerWho)`. It sends no `listState`, and no row says its group.

## Change

1. **Every state in one read: `--state every`** on `--all`, `--every-project` and `--mine` (both CLIs).
   - The CLI sends `all=1&order=state&state=every`. The board accepts `every` as a list state for the across lists
     only (all=1, or one project with mine=1): it keeps no group filter and answers `listState: 'every'`. An older
     board refuses the unknown state (400), so the CLI says the board is older; never a one-state list read as all.
   - Each row names its group (open, built, held, done), so a count can be checked against it. The footer counts per
     group: "9 tasks across 3 projects: 4 open, 1 built, 2 held, 2 done."
   - A one-project list already takes `--state done`; this form is the across lists' only way to see finished work.
   - Finished history is capped (review rounds 1 to 4): the board sends the done group newest finished first, and only
     the latest 20 (`tasklist.EVERY_DONE_SHOWN`), with `doneCount` (every done task the list covers) and
     `projectCount` (the projects of every task it covers, unsent done ones too). `count` stays the rows sent. The
     footer counts from those, and a line after it says "Showing the 20 most recently finished of N done tasks" and
     names the one-project `--state done` form (on `--mine`, that it lists everyone's). The printer keeps the same cap
     on what it is sent. A done list of its own is unchanged: every row, in the order it had.
2. **The filtered across lists say what they leave out.** After the footer of `--all`, `--every-project`, `--mine`
   (open, built, held), one line: "Tasks listed under built, held or done are not on this list: kosmos task list
   --all --state every". It names groups (a row's first word), not labels: a held row can also read "built".
   `--stale` adds ", and open ones active more recently," since it keeps only quiet open tasks.
3. **Every label on a row.** The board adds `labels` to each across row: every state word that applies, in order
   (held, built; done for closed; open when nothing else). A row prints its group and then any other label it
   carries: "#4  held, built  ada  Fix it". Built follows the reader's own rule (builtForReader) as the group does.
4. **Help**: the `--state every` form, and one sentence that a member and a non-member see the same rows for a
   project both can read (the card's second "settle" item). Nothing else of the help changes.

## Settled while there

- "Held and finished at once": on main both close paths drop a hold and a finished task refuses a new hold, so the
  reading is held and built. Not a code change; written on the card.

## Not in this card

The Tasks view on the page; the one-project list (it already reads every state with `--all`).

## Checks

- Engine tests for acrossLines: every-state rows and footer counts, the left-out line on each filtered form, labels
  on a held and built row, the older-board refusal.
- Server test: `state=every` on all=1 answers every group with `listState: 'every'` and per-row labels; refused on
  a plain one-project list; a held and built task carries both labels.
- CLI tests (install/kosmos and the Windows CLI) for the new form and its refusals.
- Existing tests that pin the across lines and help text, swept and run; full validation.
