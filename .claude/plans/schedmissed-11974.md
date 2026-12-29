# schedmissed-11974: a repeating task nobody is on waits on the person when its runs are missed

Card: kosmos#11974 (follow-up to #11034, from the 12-28 feedback: on 0.8.79 a repeating task missed 11 runs over days and nothing reached the agent or the person).

## Finding
A repeating task with nobody on it reads `scheduled` (#5456: a schedule outside Kosmos runs it). Every missed-run signal skipped it: taskState read `decision` only with a holder, and the icon count, the one phone notification and Leave it all skipped `whoOf(t).length === 0`. With no owner there is no due-run nudge, and the Assigner does not hand it out. So a stopped outside schedule missed runs with only the task page saying so.

## Change
- engine/tasks.js taskState: a repeating task with nobody on it reads `decision` when `waitingOnPerson` (only the missed-run rules can set it for such a task).
- engine/missedtell.js: the icon count, the phone push and Leave it no longer skip a holderless task; the push names "Kosmos" (no agent asks); a new seed mark `missedpush-seeded-11974` so stalls already waiting at update are recorded, not sent.
- Review 2: a holderless task that has never reported a run (`lastRunAt`) waits on nobody: many outside jobs never report, and one that never did cannot be shown to have stopped.
- web/index.html: holderless row wording ("No run has been reported for these ... Check what runs it on its schedule"); owned wording kept literal (ios/LogicTests/tasks/main.swift pins it); who chip "On a schedule"; the day band says what happened for a missed-run wait, never beside a run post or over an agent's question.

## Decided, and why
- iPhone mirror (ios/Kosmos/TasksLogic.swift) wording for a holderless task is the NEXT slice on this card: it needs an iPhone CI turn. Until then the iPhone shows the owned sentence ("Ask its agent") for a holderless row; before this change it showed no row at all.
- The holderless pushes share one cooldown key (Kosmos): two stalls in one window send one push, the other is recorded quiet and shown on the board.

## Deferred (nits from review 4)
- Day band singular "Its scheduled run did not happen." when several were missed in a row.
- For an owned task the band says "did not happen" where Kosmos knows only that no run was reported.
- missedpush-10152 control asserts the agent name is not "Kosmos", not that it is the agent's name.
