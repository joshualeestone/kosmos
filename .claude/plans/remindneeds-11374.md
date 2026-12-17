# remindneeds-11374: a reminder reaches an agent that is waiting on someone

Card: #11374. Found by Homer on Windows: a reminder due 05:51 was still held at 06:49, because the card was on needs_you.

## Cause
`reminders.sweep` typed only into `assigner.idleCard`, which needs `state === 'idle'`. An agent's own `needs_you` or
`blocked` report stands until it is cleared, so the reminder waited as long as the question did, then read as missed.

## Change
- `status.reconcileReport` sets `askingAtPrompt` when the agent's OWN needs_you stands over a screen that reads idle. The
  snapshot copies it to the card. This is `blockedAtPrompt` (#8669) for a question.
- `reminders.tellableCard`: idle, blocked at its prompt (taskwake's test), or asking at its prompt.
- The line for a card with an open question ends by saying it is not the person's answer.
- The help words in both CLIs said "when you are idle". They now say "between turns", and name the agents still held.

## Why it does not answer a question on the screen
Both of Claude Code's own questions and permission prompts make the screen read needs_you, not idle, and a permission
prompt's report is automatic (`by: 'auto'`). Neither gets the field. `deliverAutomatic` then reads the screen again for a
needs_you card and holds the line if a menu is open (not for Antigravity, whose question it looks for only under an
automatic report; there the snapshot's reading is the guard, as for an idle card). On Windows the line goes through the channel, not as keystrokes.

## The question stays
The turn the line starts sends automatic reports, and those do not replace the agent's own needs_you. Tested.

## Still held
Grok and Muse on a Mac or Linux, and Gemini in a tall window: the board reads their resting screen as unknown, so neither
field is set. Holding is the safe side. #11375 has the detail.

## Rejected
- Changing the working rules' "once you are idle" (`engine/defaults.js`): it would reissue every agent's rules for a
  phrase that is still the safe reading.
- Letting every needs_you through and trusting delivery's own screen check: one guard instead of two, on a path where a
  mistake answers a permission prompt.
- The same change for task wakes (`taskwake.tellableCard`): #8669 chose to hold needs_you there and has a test for it.
  Same reasoning may apply; noted on the card, not changed here.

## Weakest premise
That a screen reading idle has nothing open on it. A new kind of prompt the reader does not know would read idle, as it
already would for an idle card.
