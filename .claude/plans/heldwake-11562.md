# heldwake-11562: a task's wake reaches its holder while the task is on hold

kosmos#11562 (outside agent feedback, 12-19). A task's wake fired on a task waiting on the person and its holder was
never told: `engine/taskwake.js` pending() checks a held task's wake and stores it met, then owed() skipped every held
task, so nobody heard until the hold came off.

## Change
- `engine/taskwake.js` owed(): no hold keeps a met wake back, as `engine/duepasttell.js` already rules for a due date
  ("a hold stops Kosmos handing work out, not its owner learning a fact about it"). The item carries `held`,
  `forPerson` and `byPerson`, the same booleans duepasttell carries.
- tellText(): in place of "Pick it up now", the person's hold says to ask them whether this changes it; an agent's own
  hold says it is still on hold (waiting on your person, when it is), to check whether this changes that, and names
  `kosmos task unhold`. The hold is not touched.
- Tests (`engine/taskwake-8669.test.js`): the existing held case now expects the person's hold to be told; a new test
  covers an agent's --for-you hold, a plain agent hold and the person's hold, each told once with its own words and the
  hold kept, with controls that each hold is as asked. Mutation (skip restored to every hold): the new test goes red.

## Not done, and why
- Staying silent on the person's hold (iteration 1 of review): a line to the agent changes nothing on the task, and
  silence there is the same days-long gap the card reports.
- Lifting the hold when the wake fires: the hold is a separate decision, often the person's answer.

## Weakest premise
That an agent which set a wake and then held the task still wants the wake; if not, it hears one line, once.

## Iteration 2
- `kosmos task hold` (install/kosmos and the Windows CLI) said "Kosmos will not nudge anyone about it or hand it out"
  and nothing more; it now adds a sentence about wakes (iteration 3 settled its words). Pinned in cli.task-hold-4771 and
  tools.windows-kosmos-cli-570 (mutation: 2 red).
- The #8669 gates test title no longer lists a held task; taskwake.js's header says a hold does not keep a wake back.

## Iteration 3
- The screen and iPhone hold lines said the same "Kosmos does not nudge anyone about it or hand it out" with nothing
  after it. "Nudge anyone" is the Prompter nudging agents (tasks.js isOnHold), so iteration 2's reason for leaving them
  was wrong. Every held line (web/index.html's five, TaskPageLogic.swift's three) and both CLIs now add "A wake set on
  it still tells its agent." ("its agent": the holder, or with nobody holding it, the agent that set it). The paused
  project lines stay as they are: a paused project's wakes are still not told (liveTask).
- Pinned: docs/browser-checks/render-onhold-4771.js (the hint), ios/LogicTests/taskpage (the person's hold line;
  mutation: FAIL 1 of 1372), and the two CLI tests.

## Iteration 4
- Tests: a held task nobody holds tells the agent that set the wake, and the same task in a paused project tells nobody
  (owed() empty, with a control that it is told while the project runs).
- Not changed, and why:
  - The Tasks screen's "On hold" group hint (web/index.html, "about them or hand them out"): the group also lists tasks
    held only because their project is paused, whose wakes are not told, so the sentence would be false for those rows.
  - The task page's hint before a task is held: it opens "While a task is on hold", which scopes the added sentence.
