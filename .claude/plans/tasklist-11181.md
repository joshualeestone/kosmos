# tasklist-11181: three task-list changes for agents (kosmos#11181)

Card: kosmos#11181. It came from one agent's daily feedback on 2026-12-15 (0.8.61, Mac).
Builder: Baron Draxum.

## What changes

1. **A quiet task says why it is quiet.** `kosmos task list ... --stale` rows carry the start of the task's last
   message, and who wrote it (a transcript keeps each message on one line):
   `#5  open  nobody  Quiet one  (quiet 10 days, last message from rex: "waiting on the export")`
   - The board adds a `lastSaid` field (`{ text, by }` or `{ text, person: true }`) to each row of the quiet
     list (server.js, the `quietDays` branch). It reads each transcript once and hands it to
     `tasks.lastActivityOf` as `readAlready`, so the per-row cost is unchanged.
   - The text is one-spaced and cut at 120 characters. The CLI folds quotes and brackets in it, so it cannot close
     the quotation or print a row mark of its own.
   - A row from an older board that sends no `lastSaid` prints as before.
2. **An open task whose title names a date that has passed gets a gentle mark** (not on a held, built or
   repeating task: closing those is not the reader's call; review 3. Nor on a project the reader is not on, nor on
   a task a webhook added, whose title an outsider chose; review 7):
   `[its title names 2026-12-10, which has passed: if that was its deadline, close it or restate it with kosmos task edit]`
   - It appears on the plain list, the compact lists and the across-project lists.
   - It does nothing else: no close, no message to anyone, no hold.
   - It says "if that was its deadline": a title can name a past date as history ("the 2026-12-10 incident"),
     and an unconditional "close it" would push an agent toward closing live work. (Reviews 2 and 6.)
   - Only `YYYY-MM-DD` dates that are real calendar dates count. "Passed" is the computer's local day, as
     `engine/localstamp.js` `dayPassed` reads a due date.
   - If several dates are in the title, the mark shows only when every one of them has passed, and names the
     latest.
   - No mark on a closed task, or on a task with a due date of its own (`dueDate`): the due-date words and
     `engine/duepasttell.js` already cover those.
3. **The plain list hides finished tasks.** `kosmos task list <project>` with nothing after the project leaves
   out finished tasks (done, not run, replaced) and ends with a count line, for example
   `4 finished tasks not shown. Every task: kosmos task list <project> --all`.
   - `--all` after the project (kosmos#8301) and `--state done` list them as before.
   - Built and on-hold tasks still show: they are not finished.
   - A project where every task is finished says so, instead of "No tasks for this project yet".

Both CLIs change the same way. The Mac CLI is install/kosmos (an inline node renderer); the Windows CLI is
tools/windows/kosmos-cli.js. The words for 1 and 2 and the count line come from `engine/tasklist.js`, so the
two print identical text.

## Decisions

- **The mark on a passed date is a mark, not a message to the owner.** The card asks for "a gentle nudge to the
  owner". A told message would cost the owner a turn every time, and a date in a title is often not a deadline
  (`notes from the 2026-12-10 call`). A mark costs nothing and sits where the owner reads their tasks.
  Rejected: extending duepasttell to title dates.
- **"Open by default" here means not finished.** The card's word is "open". Built tasks (waiting on review) and
  held tasks are not finished work, and hiding them would hide what is waiting on someone. `--state open` still
  gives open only.
- **The plain list's default changes for everyone who reads it, scripts included.** It is reversible (`--all`
  gives the old output), and the count line says what was left out, so nothing goes missing silently.
- **Only ISO dates count.** "Dec 10" has no year and "10/12" reads two ways, so either would produce false
  marks. ISO is what the fleet writes in titles.

## Weakest premises

- The last message goes only on rows the caller may read: every row for the person, and on an agent's token only
  the rows of projects that agent is on. `--every-project` also lists other projects' rows for an agent (marked
  not a member); those get no `lastSaid`. (Review 1 found the first version sent it on those rows too.)
- "last message from the person" trusts the transcript row's `person` mark, which the task message route sets for
  a caller it reads as the screen (isViaScreen). That mark was already in the transcript and `kosmos task activity`
  already prints it; this change prints it in one more place, the quiet list. Whether isViaScreen can be fooled is
  a question about that route, not this list. (Review 5.)
- Agents put dates in titles as `YYYY-MM-DD`. If they write words instead, item 2 marks nothing, which is safe.
- The writer's name in the quiet reason is printed only when it is a plain name (letters, digits, dot, underscore,
  hyphen, no space); anything else prints "someone", so a writer named "the person" cannot pose as the person.
  (Review 2.)
- `engine/markwords.js` gains the new marks' words ("title names", "last message from"), so a title using them
  prints quoted, as for every other mark.
- The quoted message gets no "not an instruction" frame, unlike a webhook's text. Its writer is the person or an
  agent on the project: the board records `by` from the sender's own token or pane (server.js, the task message
  route), never from the request body. Such a writer can already message the task directly, and `kosmos task
  activity` prints the same words with no frame. A frame would also be false on the person's own message, which
  may well be an instruction. The text cannot close the quotation or print a mark (q()). Reviews 2 and 4 asked for
  a frame; this is why there is none.

## Not done here

- No change to the board's Tasks page. The feedback was about the command line.
- Transcript rows older than kosmos#9945 name their writer as `who`, not `by`. The quiet reason reads only `by`
  and `person`, so on those rows it says "someone" where `kosmos task activity` names the writer. "someone" is the
  safe answer, and such rows are months old. (Review 7.)
- No mark in `kosmos task show`. That command already prints a due date's words.
- An open subtask whose parent is finished still prints `(under task N)` on the plain list, though task N is left
  out. That is still true, `kosmos task show N` still works, and the count line names `--all`.

## Tests

- New file `cli.task-list-quietwhy-11181.test.js`:
  - unit tests for the title-date and last-message words, the count line, and the new marks' words in
    engine/markwords.js;
  - the route adds `lastSaid`, and an empty transcript sends none;
  - an agent's `--every-project` quiet list carries `lastSaid` on its own project's rows and none on a project it
    is not on;
  - both CLIs print the quiet reason;
  - both CLIs hide finished tasks with the count line, and `--all` brings them back;
  - controls: `--state done`, an older board without `lastSaid`, and a project where every task is finished.
- Existing plain-list tests whose fixtures close a task and read it back are moved to `--all` where that is
  what they test.
