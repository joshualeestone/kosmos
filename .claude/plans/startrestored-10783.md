# startrestored-10783: the agents a restore brought back, stopped, with one button to start each

## What was wrong
A personal backup restored on another computer makes a Kosmos of its own. Its agents' folders, rooms and messages came back, but the Agents page said "No agents yet": nothing could start them.

## Done looks like
- The Agents page lists the restored agents as Stopped, each with one Start button. Nothing starts by itself, ever.
- Pressing Start opens a window: what starting means, that a sign-in on this computer is needed, and what came with the backup that runs or loads by itself. The press there starts it.
- It starts in the same folder under the same name, so its earlier conversation, rooms and files are there.
- An agent that cannot be started says why and has no button. A start that failed keeps the agent on the list.

## How
- `engine/restoredagents.js` uses the listing built for #5536 (`restoreworld.listRestoredAgentsInChild`) and the same `discover.connect` that adds an agent from a folder.
- The page sends back a signature of what it showed. The engine lists again before the sign-in check and once more right before the start; a difference starts nothing and shows what is there now.
- An ordinary Kosmos asks one small question when the page loads (`?quick=1`) and nothing more.

## Decided, and what would change it
- An @word in the instructions is a warning only when a file of that name is there, because the words Kosmos itself writes ("@all") would put a warning on every agent. What cannot be told keeps the warning.
- Two git settings that only say how a disk spells names are one quiet line.
- A provider whose sign-in cannot always be checked is said before the start, not refused.
- The other computer's setup guide is not offered: this Kosmos has its own.
- Weakest premise: that a person reads the lines before pressing "Accept and start". The alternative, refusing every agent with a hook, would leave real agents dead.

## Not in this change
- The iPhone app does not list them; the page in a phone browser does.
- Left-out files: #10780.
