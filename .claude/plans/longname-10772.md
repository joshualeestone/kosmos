# kosmos#10772 and kosmos#10770: prompts that lose their buttons when a window is narrow or a name is long

## Problem
- #10772: a long file name wraps "Do you want to create ...?" over more rows, and the prompt had no Allow and no Deny. Both
  layouts; measured on 2.1.345 at 80, 60 and 44 columns.
- #10770: Claude Code 2.1.337 wraps its question's footer ("... · Esc to" / "cancel"), from 46 columns down for one question
  and already at 58 for two. Kosmos then saw no question at all, so it showed no choices and would have typed a message into it.
- Found while measuring: in the older layout, with the highlight on "Type something.", a pressed choice was typed into the
  person's own words and answered nothing.

## Change
- `engine/status.js`, `claudePermissionPrompt`: up to five rows straight under the question are part of it, the last ending
  in "?". A file named like a question ("Do you want to ...") gets no buttons;
  a hook's reason or a tool's argument above "Do you want to proceed?" changes nothing. `more` says how many rows, and
  `chat.questionAbove` uses it, so the whole question is part of what a press is checked against.
- `engine/chat.js`, `permissionCard`: a file name drawn over more rows is shown without false spaces (`claudeJoinRows`;
  approximate, and said so there). The comparison before a press uses the raw rows, never this.
- `claudeRows` joins the older question footer too, so every reader sees it whole.
- `claudeQuestionMenu`: no choices while the free row is highlighted: the footer says a text field has the keys ("ctrl+g to
  edit in ..."), or the row itself says so (its label, or its place above "Chat about this" once words are typed over it).
- `chat.claudeMenuRefusal`, the last look before anything is typed, now also looks when the board could not tell what the
  agent is doing. A narrow 2.1.337 question read that way, which is how a message got into it. Every sender passes here.

## Not changed
- The path that sends an answer. A permission prompt on 2.1.337 never wrapped its footer (90 to 34 columns). At 26 columns it
  is not read, as before: Kosmos opens agents at 80.

## Proof
- Every open form captured on 2.1.337, 2.1.341 and 2.1.345, with each of the four ways to send and each card state that can
  be wrong: nothing is typed. The older footer wrapped at every width from 26 to 100 with five editor names: always seen.
- Captures from real 2.1.337 and 2.1.345 windows, tests in engine/chat.promptlayout-10763.test.js; every older capture reads
  as before.
- Pressed on a real 2.1.345 agent from a 390-pixel page with a long file name: Deny left no file, Allow wrote it.
