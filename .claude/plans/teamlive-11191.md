# teamlive-11191: a team's project shows its work live (kosmos#11191)

Josh asked that "an added team lives as a project showing its workflow live". The decision note is on the card (comment
7844415956). It is stacked on #11188 (PR #11468).

## Change (web/index.html)

- A project made from a marketplace team gets a **Messages / Work** switch above its room. Messages opens first, every
  time the project is opened.
- **Work** shows:
  - **Waiting on you** first, with only real things: tasks on hold for the person, built tasks ready for them to
    check, and agents asking them something.
  - **One row per team agent**: its picture, name and role, what it is doing now, and the task it has open in this
    project, or "No open task here".
  - Tasks held by nobody, or by someone not on the project, are still shown.
- While Work shows:
  - the room's search and archive are hidden;
  - new messages count on the Messages button and are not marked read;
  - the reader's place in the messages is kept.
- A hand-made project has no switch.

## Rejected

- A marker moving through the team's steps: nothing records which step the work has reached.
- Starter tasks for each step.
- Opening on Work.

## Check

docs/browser-checks/render-teamlive-11191.js covers Chromium and WebKit at 1280 and 390 wide: 116 checks, including:
- a hand-made project has no switch;
- the lanes follow the board, and focus is kept;
- unread messages and the kept place;
- the project opening again on its messages, with them marked read (through the list);
- the narrow read-aloud row.

## Weakest point

This assumes people read "what each agent is doing now" as the live workflow Josh meant. If he wanted the steps, the
change is to show the team's steps as a plain list under the rows, never ticked off.
