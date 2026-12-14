# kosmos#11061 slice 1: the external imports question gets its own reason code

## Why
The board reports Claude Code's "Allow external CLAUDE.md file imports?" question as `needs_you` with a sentence
and no reason code; only the trust prompt has one (`trust_prompt`, #9701). #11050 makes the promote gate give this
question its own verdict, and with no code it has to match the sentence, which the gate's own rule forbids on a
coded board.

## This slice (engine only)
- `engine/status.js`: the imports entry in `CONSENT_PROMPT_HEADINGS` carries `reason: 'external_imports'`.
  `consentPrompt` returns the matched heading's code (only when a heading labels the live dialog), and `classify`
  passes it through, as it does `trust_prompt`. Every later path (the screen-leads reconcile, the card) already
  carries `reason` whatever its value, so nothing else changes. The card comment names the new code.
- Nothing changes in the promote gate on main: it treats any coded `needs_you` other than `trust_prompt` as
  "not trust, not online", which is what it does for this question today.

## Not in this slice
The gate half (match `reason = external_imports` on a coded board, keep the sentence as the fallback) changes
`tools/staging-agent-online-check.sh` as #11050 leaves it. #11050 is open (Baron's) and runs from a tools worktree
at the 0.8.60 freeze, so building on it now would mean editing code that is not on main. The card stays open for
that slice once #11050 merges.

## Decisions
- **Code name `external_imports`**, the one the card proposes. Rejected: `imports_prompt` (closer to
  `trust_prompt`), since the card and #11050's review already use the other name.
- **The code lives on the heading entry** rather than in `classify`, so it is set exactly when the entry labels the
  live dialog, with all its existing guards (the accept row must be the last "Yes" row, below the heading).
  Weakest premise: a later labelled entry that should carry a code must remember to add one; the test pins that the
  other labels (bypass, auto-compact) carry none, so adding one is a deliberate change.
- **Review 1: the imports entry also requires the live highlight to be one of its own answers** (`selected`, as the
  auto-compact entry). Without it, an answered copy of the question above a live dialog with no "Yes" row kept the
  label, and would have kept the code, which the gate half will route on. This also changes the LABEL on that one
  screen (to the generic sentence), which is the true reading: the live dialog is not this question.
- **Review 3: `importsDialogIn` is left with that limit, and carded as #11067.** It feeds the page's imports buttons
  and chat's typing refusal, keys on the answer rows, and still reads the stacked screen as the imports question.
  Changing it changes chat and server behaviour outside this card, and on that screen it errs safe (it refuses
  typing at a dialog). So the label and code are closed here; the comment says so and names what is left.
- **Review 3: `startupDialogIn`'s trust branch also returns `reason: 'trust_prompt'`,** so that reader gives the
  same codes as `classify`. No caller reads it today and no test compares its whole object. Weakest premise: the highlight must sit within 8 rows above the footer
  (`CONSENT_PROMPT_SELECTED_REACH`), as it does on the captured screen (3 rows) and on the auto-compact notice.
- **No key when there is no code** from `consentPrompt` (absent, not null), so its existing callers and tests that
  read `because`/`evidence` see the same object as before. The card still always carries `reason` (null when none).

## Tests
- `engine/status.test.js`, two tests:
  - `classify` and `consentPrompt` give `external_imports` on the live question; controls with no code on an
    unlabelled dialog, a quoted heading, an answered copy above another dialog, the bypass dialog and the
    auto-compact notice (each first proven labelled), and (review 1) an answered copy above a live dialog with no
    "Yes" row; the trust prompt keeps `trust_prompt`; `startupDialogIn` gives both codes.
  - a real `snapshot()` card carries `reason: 'external_imports'`, with an idle card's null as the control.
- Mutants, each caught: the code removed from the entry (fail 2), `classify` dropping it (2), every label coded (1),
  a code with no label (1), the `selected` rule removed (1), its "Yes" branch removed (1, review 2's case with the
  highlight on "Yes, allow external imports").
- Related: 51 files that mention the question, the consent reader, `reason`, `trust_prompt`, the golden card or the
  auto-compact notice: 1633 pass, 0 fail, 36 skipped.

## Review
| Round | Severity | Finding | Fixed by |
|---|---|---|---|
| 1 Opus | MINOR | an answered imports question above a live dialog with no "Yes" row kept the label, and would keep the code | `selected` on the entry; a test of that screen |
| 1 | NIT | the screen-leads comment said only the trust dialog sets a question row | reworded |
| 2 Sonnet | NIT | no case with the live highlight on the "Yes" answer | one assertion; mutant without that branch caught |
| 3 Opus | MINOR | the comment and plan said the limit was closed, but `importsDialogIn` keeps it | reworded to "for the label and the code"; #11067 filed |
| 3 | NIT | `startupDialogIn`'s trust branch had no code | `reason: 'trust_prompt'` and an assertion |
