# kosmos#11183, slice 2: Claude Code's own question form reads "Question", not "Issue"

## The problem

Josh's iPhone, 12-15: an agent on Claude Code 2.1.339 asked two questions through AskUserQuestion. Slice 1
(PR #11187, branch q339-11183) fixes the reading of that version's dialog. This slice fixes the WORD: even when the
dialog is read, the card says "Issue", the red word for something broken.

Why: `Question` is shown only for `state === 'needs_you' && stateReportedBy === 'agent'`, a needs-you the agent reported
itself with `kosmos report`. Every screen read stays red by #2808's design ("absence is never an agent typed it"). But
Claude Code's own question form IS the agent asking on purpose: the model chose to call AskUserQuestion. It is not a
technical prompt.

## The change

A new card field, `askingQuestion`, read from the screen exactly as #6091's `awaitingApproval` is.

- `engine/status.js` `askingQuestionOf(scraped, status, text)`: true only when the screen read is needs_you with the
  generic asking reason (ASKING_GENERIC) AND `claudeQuestionMenuUp(text)` (the question form, not a permission prompt
  or any other menu) AND the reconciled card is still needs_you. The pane card sets it; the paneless card carries false.
- `engine/cardlabel.js`: labelOf and reasonOf (the agent's own `kosmos report show`, Today) say Question.
- `engine/projects.js`: the member carries it (same `isNamedOurs` gate as awaitingApproval), so pjMember's shared
  cardStOf de-alarms the row, and isOwnQuestion counts it as a question. Review 1: a screen read IS tied to a project
  when a fresh report names one (status.js rule 3, #763), and then a red project pill sat over a calm row (#5688).
- `web/index.html`: cardStOf, stateCopyOf, the reason sentence ("Looks like it has asked you a question", hedged
  because it is a screen read), and ONE_STATE_FIELDS.
- iPhone `BoardLogic.swift` and Android `AgentsLogic.kt`: parse it; the word is Question and the pill is the blue asks.

## Rejected

- **Setting `stateReportedBy = 'agent'` for a screen read.** The Recommender acts on `stateReportedBy === 'agent'`, and
  #2808's rule that a screen read is never "the agent said so" protects more than the label. A separate field changes
  only the word and the colour.
- **Reusing awaitingApproval's "Needs permission".** Wrong word: the agent is asking a question, not for permission.

## Tests

- `web.question-pill-11183.test.js` (9): the 2.1.345 and 2.1.29x captures, single and multi-question, with no report and
  with a hook report, set it; controls: a permission prompt (which is awaitingApproval), a prose question, a non-needs_you
  card; the page's cardStOf and stateCopyOf derived from the page; cardlabel; the phone source lines.
- `engine/projects.test.js`: a real board member on the form carries it; the permission member does not; neither counts.
- `fixture-discipline.test.js`: READ_BY_PROJECTS includes it. `render-talk-goldencard-2519.test.js`: in the inventory,
  and the recorded card carries it (one key added, not a re-capture: a re-capture from this Mac's live board changed
  five unrelated values).
- Browser check `render-needsyou-dealarm-2808.js`: a card and a project row on the form render calm, with the same border
  as a reported question; control: the plain scraped card stays red.
- iOS LogicTests and Android AgentsLogicTest: parse, word and pill, with a control row without the field.
- Mutants, each caught: askingQuestionOf always false; each cardlabel line; the page's stateCopyOf line; the page's
  cardStOf clause (unit and browser); the projects member carry.

## Weakest premise

That every AskUserQuestion dialog is the model asking on purpose. It is today: Claude Code draws that form only for the
tool. If a future version drew the same form for a technical prompt, the card would read calm where it should read red.
claudeQuestionMenuUp excludes the permission prompt, which is the one technical prompt that looks similar today.

What would change my mind: a capture of Claude Code drawing the question form for anything other than AskUserQuestion.

## Depends on

Slice 1 for 2.1.339's capitals. On main without slice 1, a 2.1.339 form is not read at all, so this field stays false
there; it is correct for every version main already reads.
