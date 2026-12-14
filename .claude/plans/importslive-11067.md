# kosmos#11067: importsDialogIn reads the live dialog only

## Why
`importsDialogIn` (engine/status.js) decides whether the live dialog is Claude Code's external imports question. The
page's imports buttons (`importsAskNow` in server.js), the decline route (server.js), and chat's imports sentence and
typing refusal (engine/chat.js) all read it. It keyed on the answer rows: the last "Yes" row on screen must be "Yes,
allow external imports", with "No, disable external imports" beside it. So an answered copy of the question still on
screen, above a different live dialog with no "Yes" row of its own (`❯ Keep going` / `Stop`), read as the imports
question, and the page offered "Continue without them" for a dialog that is not it.

**Not closed here: #11050's gate path.** On a coded board the promote gate trusts the board's imports sentence, which
is the card's label from `consentPrompt`, not this function. That label is fixed by #11061 (April), which gives the
imports heading entry a `selected` check. Until it merges, the board's label and this function disagree on the
stacked screen: the label still says imports, and the page draws no imports button (review 1).

## The change
- `importsDialogIn` also requires the LIVE highlighted row, meaning the last row within
  `CONSENT_PROMPT_SELECTED_REACH` above the bottom row that starts with `❯ ` (numbered or not, under any left
  frame), to be one of the two imports answers. Review 1: `consentPrompt`'s own walk skips numbered rows, so reusing
  it let a numbered live dialog under a still-highlighted answered copy read as this question. The answer-row check is unchanged.
- Tests in `engine/trust.decline-imports-8039.test.js`: the stacked screen (with the answered copy both still
  highlighted and not) reads false, and `startupDialogIn` still reads the live dialog, so chat's refusal holds
  through the consent path. Control: the live question reads true with the highlight on either answer, and with an
  earlier different dialog above it; with no highlight at all it reads false.

## Decisions
- **Own answer-row patterns, not #11061's `selected` regex.** That regex is on April's open branch, not on main.
  Reusing it would tie the merge order; the function already has the same two answer patterns. The heading list
  is not touched, so the two PRs merge in either order.
- **No highlight means false.** Weakest premise: the live imports question always draws `❯ ` on one of its answers
  within 8 rows of the footer, as every capture shows (3 rows). If one ever does not, the page draws no imports
  button and chat refuses through the consent path with the generic sentence: the safe side.
- **Typing refusal:** checked by asserting `startupDialogIn` reads the stacked screen; `claudeMenuRefusal` ends in
  that same reading, and the never-turned idle path reads `startupMenuIn`, which calls it first.
