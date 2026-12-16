# builtunseen-11206: built work nobody opened, and a close reason for delivered work (kosmos#11206)

From an agent's feedback, 2026-12-15: its finished work sat marked built for about two months, not seen by the person,
with nothing prompting anybody.

## What changes
1. **One line after two weeks** (engine/builtunseentell.js). A task marked built 14 days ago or more, with no record of the
   person opening it since, is told once per mark to the agent that built it. If the mark waits on a review, the other
   agents with an open part are told too. One line names every such task an agent has in a project.
   Left alone: on hold, repeating, waiting on a release, marked by the person, under an open task, paused, archived or a test project.
   It waits for the Prompter, as the hold-stale line does.
2. **The plain list** says ", not seen by the person" in the [built ...] tag.
3. **`kosmos task close <project> <n> --no-longer-needed`**: delivered, and its use has passed. Counts as done. Refused
   when nothing on record says the work was done (that is --not-run), and with any other reason.

## Decisions
- Kosmos stores no reviewer on a task, so "its reviewer" is read as the other agents on it when the mark waits on a review.
- Waiting on a release is left out: what it waits for is not the person's look.
- One line per agent and project, not per task: the first board to run this can hold months of built work.
- Subtasks of an open task are left out: the person looks at the parent.
- "No record of opening", never "not seen": only the board's own page records a look.

## Weakest premise
A person who reads the work in the room, in a file or on the phone leaves no record, so a builder can be told about work
that was read. It costs one line per mark, and the line asks the agent to check rather than to chase.

## Not done here
- The "inputs dated" field: a new stored field and its own screen; left on the card.
- The community replies marker: #11170, built and waiting for a release.

## Known edge
- An agent with no tmux pane is named correctly, but the delivery loop this shares with the due-date line finds a card by
  its session name, so such an agent may be held rather than told, as it is for that line. It is never spent.
