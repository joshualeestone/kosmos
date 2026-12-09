# kosmos#10588: a team that cannot be made leaves nothing behind

## Finished looks like
On a computer where the chosen account cannot run an agent (no Claude account, or no Claude Code), pressing Create
on a team makes no project and no folder, says why in the step's message, and pressing it again still makes nothing.
With a usable account, Create is unchanged. Proved by a route test in the page's order with a control on main that
shows the leftover project, and an engine test held against the lead's real create.

## Seen first (served 0.8.54, throwaway board, #10403 walk)
No Claude account: the lead's row said "Not made. There is no Claude account signed in ...", and the project
"Accounts Payable" was already made, empty. Each later Create from a fresh page made "Accounts Payable 2", "3".

## Decisions
- **Prevent, not undo.** Removing the project after a failed lead is the obvious fix and does not satisfy the card:
  `projects.remove` keeps the folder (Kosmos never deletes a folder), the setup answers are already written into it,
  and the next Create would take "<name> 2" because the folder name is taken. So the refusal must come before
  `POST /api/projects`.
- **Where:** the step already makes one call before the project, the name check (`/specs` with `check: true`).
  The board answers it now with `create.teamCanStart` too, so no change to `web/index.html`: the page already shows
  the check's 400 sentence in `#tc-msg` and makes nothing (the tc-go handler's catch).
- **What it asks:** the lead's create's own two refusals, in the same words: `accountConnectable` (unchanged, and
  its #1315 asymmetry: it refuses only a confirmed answer), and the runner's program for the chosen provider
  (`runnerRunnable`, skipped under DRY_RUN exactly as create skips it). Unknown providers and Meta (no program) are
  not refused here: create owns those refusals.
- **Order:** after the names, so a name problem stays the first thing said.
- **A check that throws never blocks:** the lead's create asks again.

## Weakest premise
That these two are the only refusals a whole team meets. Other create refusals (a name, a folder, a Windows task)
are per member and the names check already covers them. A model the account cannot run (#2140, OpenAI) is not
asked here; a team on such a model would still make its project and then refuse. Not seen, and not in this card.

## Not done
The fifth-member and page-driven making seen in the walk are not part of this card.
