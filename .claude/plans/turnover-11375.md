# turnover-11375: know that a Grok, Muse or Gemini agent is between turns

Card: #11375, the gap #11374 left. Built on top of branch `remindneeds-11374` (PR #11377).

## Cause
A reminder or task wake reaches a waiting agent only when its screen reads idle. Grok and Muse on a Mac or Linux, and
Gemini in a tall window, read `unknown` at rest, so the line waited as long as their question or block did.

## Change
- The report route keeps the time of an automatic idle (`activity`, key `turnend`), also when a standing question refuses
  the report. The `working` mark beside it already works that way.
- `status.turnOverSince`: for those three agents only, the turn end is newer than the agent's own wait and newer than the
  last sign of work.
- The snapshot passes that on only for a fresh look at a screen that reads `unknown`. `reconcileReport` then treats it as
  at rest for `askingAtPrompt` and `blockedAtPrompt`, and for nothing else: no card changes its state or words.
- The help for `kosmos remind` no longer lists exceptions.

## Why it does not type into a question
An open Grok or Gemini question is read from the screen before `unknown` is reached. An automatic report (a prompt) never
gets either field. Delivery looks at the screen again before typing. Muse has no prompts: Kosmos draws its screen.

## Left out
- Antigravity: its resting screen is read, so `unknown` there can be a question in front of the person.
- A failed turn (reported as blocked, not idle) is no turn end, so the agent stays held.

## Rejected
- Teaching the screen reader each resting screen: one more parser per program and version. The agent's own report is
  already sent.
- Using the `turn: 'end'` field on the report line: a refused report leaves no line.

## Weakest premise
That both edges of a turn reach the board. If the start of a later turn is lost, the line can be typed while that turn
runs, where it waits in the program's queue as any message to a busy agent does.

## Checked
`engine/turnover-11375.test.js` uses real reports, real cards and recorded Grok and Gemini screens. Removing the rule, either time
test or the agent list turns it red. Not seen on a live Grok, Muse or Gemini agent.
