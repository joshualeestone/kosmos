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
- `status.promptIsClear`: for Grok and Gemini the prompt must be drawn on the screen, with no Gemini
  question or running turn above it.
- The snapshot passes that on only for a fresh look at a screen that reads `unknown`. `reconcileReport` then treats it as
  at rest for `askingAtPrompt` and `blockedAtPrompt`, and for nothing else: no card changes its state or words.
- The help for `kosmos remind` no longer lists exceptions.

## Why it does not type into a question
Grok and Gemini questions are read from the screen before `unknown` is reached, except Gemini's drawn with its prompt
below (a recorded screen); `promptIsClear` catches that one. It also holds a menu, a sign-in page and an empty screen,
which all read `unknown`. An automatic report (a permission prompt) never gets either field. Muse's screen is Kosmos's own.

## Left out
- Antigravity: its resting screen is read, so `unknown` there can be a question in front of the person.
- A failed Grok or Gemini turn reports blocked, not idle, so it is no turn end and the agent stays held. Muse reports idle
  for its first failure and for a quota refusal, so a reminder can be spent there, as on an idle Muse agent today.
- A turn that ends without any report (perhaps Gemini's Escape) leaves the agent held until its next turn ends.
- Words somebody left unsent in the prompt: the line joins them, as it does today for an idle Grok or Gemini agent. Grok
  puts a suggested next message there after a turn, which looks the same in the plain text Kosmos reads.

## Rejected
- Teaching the screen reader each resting screen: one more parser per program and version. The agent's own report is
  already sent.
- Using the `turn: 'end'` field on the report line: a refused report leaves no line.

## Weakest premise
That both edges of a turn reach the board, in order. If the start of a later turn is lost or late, the line can be typed
while that turn runs (Gemini's screen is checked for one). The same holds if the agent starts a second run of its own
program inside a turn, whose end is reported under its name. The line then waits in the program's queue, as any message
to a busy agent does.

## Checked
`engine/turnover-11375.test.js` uses real reports, real cards and recorded Grok and Gemini screens. Removing the rule, either
time test, the prompt test, the question-above test or the agent list turns it red. Not seen on a live Grok, Muse or Gemini agent.
