# kosmos#10763: read the question menu and permission prompt newer Claude Code versions draw

## Problem
Claude Code 2.1.341 (its "latest" channel) and 2.1.345 draw both screens another way. Kosmos read neither: no question, no
choices, no Allow or Deny, and a typed message was not held back from an open form.

## Change (engine/status.js, a few lines of engine/chat.js)
- The older layouts are read as they were, but for four things: no buttons while the "don't ask again" rule is highlighted, a file
  name long enough to wrap the question now gets its buttons, choices its reader refused are no longer listed, and the card no longer shows the "│" a wrapped row is drawn behind. The newer question menu has its own strict reader (`claudeAskMenu`): the header
  "Ask · ...", one question, numbered choices 1..n, the free row last, one highlighted choice, and the exact footer.
  Anything else reads null, so no button.
- `claudeQuestionMenuUp` (never type over an open form) knows every form of the newer layout by its free row, its header or
  its "Submit answers" row.
- A permission prompt is known by any footer ending "esc to cancel": its hints come and go (no "tab to amend" while another
  option is highlighted). A web fetch's ends "enter to confirm · esc to cancel"; only its own question counts there. While an
  option is being amended a digit is typed into it, so nothing is offered. The plan approval and Claude Code's own pickers are
  held (nothing typed at them), never offered.
- The same holds while "Yes, and don't ask again for: curl *" is highlighted: the rule is a text field there (measured: "curl *4").
- A narrow window wraps the footer anywhere, even inside "esc to cancel": its rows are joined before any reader looks.
- A long file name wraps the question over more rows (measured at 80, 60 and 44 columns): up to five rows straight under it
  are part of it, the last one ending in "?". A file named like a question ("Do you want to ...") gets no buttons. Anything else there still gets no buttons.
- The folder question's footer is matched in either case.
- `chat.optionsIn`: no buttons for a form that is open but not answered by key.
- `engine/permgrow.js` (#8952) makes a short window taller for a cut one-question form too. At the 80x24 an agent starts at,
  this layout leaves choices out ("↓ 4 more"), where the older one drew everything; without this a long question would have
  no buttons and a typed reply would be refused.
- The answer path (`answerQuestionMenu`, `closeQuestionMenu`, the route) is not changed.

## Not in scope
Several questions in one form, and checkbox forms, still have no buttons, as with the older layout (#10769). The older
layout's own footer, wrapped by a narrow window, is still not read (#10770).

## Proof
- Captures from real 2.1.341 and 2.1.345 windows at 80, 60 and 44 columns: test-support/claude-screens/*-2.1.34[15].txt.
- engine/chat.promptlayout-10763.test.js; docs/browser-checks/render-permcard-6727.js (both screens, phone and desktop,
  with the older layouts beside them).
- On a throwaway board with real 2.1.345 agents, pressed from a 390-pixel page: Allow ran the command, Deny did not, choice
  2 picked choice 2 for a short and a long question, a typed reply closed the question and arrived. A question cut at 80x24 grew to 52 rows, choice 2
  was picked, and the window went back to 24; a 60-line command likewise showed Allow and Deny.
