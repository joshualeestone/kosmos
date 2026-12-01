# heavysettings-9543: no heavy-job box over the page; one quiet line in Settings

Card: kosmos#9543, items 1 and 2 (Josh's screenshot 2026-11-30 20:10: the box covered the message he was reading). Aim: 0.8.40.

## Finished looks like
- Nothing about heavy jobs is drawn over any page: #heavy-slot, its .utoast.heavy style and its :empty rule are gone.
- Settings, Computer section (?sec=mac), "Keeping agents running" (the box whose subject is this computer: its checks sit there), carries one hint line, #set-heavy, hidden when nothing runs: "Angel is running a long job on this computer, since 09:05." or "Long jobs are running on this computer: Angel since 09:05, Mona Lisa since 14:30." No badge, no toast, no sound.
- In a person's words: the agent's display name and the time. The job's label (the agent's shorthand, often a card number) and the line of turns are not shown. One entry per agent, its earliest time; "long jobs" when it has more than one.

## Decided
- Home: Settings, Computer section, "Keeping agents running", under the computer checks, not the Agents tab. The fact is about this computer's load, the box already says how this computer keeps agents going, and a person who wonders why the computer is busy looks at this computer's settings. Rejected: the Agents tab (the card rejects a box there; a line there is still on the page people work in), the Updates box (unrelated), the agent's own page (the job belongs to the computer, not to the conversation).
- The label is dropped, not reworded: it is free text an agent writes, so no rule can make every label read well to a person.
- The line of turns (heavyLine) is no longer shown: who waits for a turn is between agents. The server still sends it, and `kosmos heavy` still prints it for agents.
- The browser check keeps its file name (render-heavy-9217.js) so its wiring in the six guards stands; its assertions are rewritten.

## Weakest premise
That the covering is what Josh objected to, not the wording or that a job runs at all (the card's own weakest premise). This change fixes covering and wording; it cannot make a job not run.

## Measured
- web.heavy-9217.test.js (the real function lifted from web/index.html): all arms pass; see the PR body for the count at the final commit.
- docs/browser-checks/render-heavy-9217.js against a board from this worktree, through queued-heavy --light, at 5de5332f1e, which visited five views (agents, projects, tasks, settings, Settings > Computer): all passed. The final commit's check visits seven (detail and create added) and has a second scan for positioned boxes; its count is in the PR body, not here.
- Mutant (paintHeavyJobs also appends a fixed box with the same sentence to the page): the check went red on every view, then the page was restored from git (tree clean).
- Full suite: not run before the PR (Splinter, #9486): focused tests and guards, then CI.
