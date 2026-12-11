# multiquestion-10769 (kosmos#10769)

## Why
An agent that asks Claude Code's question form with two or more questions in one call could not be answered from Kosmos:
no buttons, and a typed reply was refused ("answer the question in its window first"). From a phone the agent waited
until somebody reached its computer. Measured on 2.1.337, 2.1.341 and 2.1.345 (the card; captures with #10763).

## What
- `engine/status.js`: the newer layout's reader (claudeAskMenu) also reads the several-question form. Its header is
  "Ask  <name>  <name>  Submit" (a tick after each answered name) and its footer may carry "←/→ to switch". Each question
  tab is read by the one-question rules (choices 1..n, one highlighted, the free row last). The Submit tab is read only
  when it is exactly the answers ("Name:  value" rows) over "1. Submit answers" / "2. Cancel" with Submit highlighted.
  The open tab is drawn in colour only, so its name is not read; the question's identity carries the header row, so two
  tabs with the same words, or a tab before and after a tick, are never one question to the press that checks it.
- A cut several-question form is grown like the one-question form (claudeAskCut no longer refuses its header).
- Nothing else changes: the press (answerQuestionMenu) and the close for a typed reply (closeQuestionMenu) already read
  the screen through this reader before and after. A digit answers the open tab (the next tab then reads as answered);
  a typed reply sends Escape, which closes the whole form, and is delivered only once the form is gone.

## Not in this branch
The tick-several form (multiSelect): space ticks, and what a digit does there is not measured. It keeps no buttons and
is still never typed at; its words already show on the page. Follow-up card after measuring it on a real agent.

## Checked
- New engine/chat.multiquestion-10769.test.js (captures plus a second tab built from the first); the #10763 tests that
  pinned "no buttons on several questions" updated; every test file naming the reader, the press or the close run.

## Weakest premise
That a digit on a question tab answers it and opens the next, and that "1" on the Submit tab submits (the card's
description of 2.1.345, not a key press I watched myself). If a digit only moved the highlight, the after-read would
show the same tab and the press is reported unconfirmed, never as answered; nothing is typed into a free answer, since
a highlighted free row is refused before any key.
