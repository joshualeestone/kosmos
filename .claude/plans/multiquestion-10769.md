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
  Each answer row must name its tab, in order, and hold no ";" (the identity joins the rows with "; ", so an answer
  holding it could make two sets of answers read alike). Cancel is not offered as a button (it throws every answer away).
  The open tab is drawn in colour only, so its name is not read; the question's identity carries the header row, so a
  tab before and after a tick are never one question to the press that checks it. Any two tabs with the same words
  and choices, answered or not, do read alike, so a press for one could land on the other (a known limit; a test
  pins that the identity is the header row, not which tab is open): nothing is final before the Submit tab, which lists
  every answer under its tab's name.
- A cut several-question form is grown like the one-question form (claudeAskCut no longer refuses its header).
- `engine/chat.js`: a typed reply never closes a several-question form (closeQuestionMenu refuses and presses nothing):
  Escape would throw away answers already given, and what it does on this form is not measured. A form of the menu the
  reader cannot answer (a highlighted free row, a cut, an unknown step) also refuses a typed reply before any key,
  rather than reading as nothing to close. After Escape on the one-question form, any form of the menu still up
  refuses, not only one with buttons. No refusal sentence offers typing a number on this form.
- `server.js`: on a several-question form only a press of a page button answers (it carries `asked`, the screen it was
  drawn for). A typed digit is not pressed: the screen moves on after each answer, so a "1" typed while the page showed
  the last question could submit the whole form.
- `claudeRows` joins a footer from the highest row that starts one, so a footer wrapped over three rows is read.

## Not in this branch
- The tick-several form (multiSelect): space ticks, and what a digit does there is not measured. It keeps no buttons and
  is still never typed at; its words already show on the page. Follow-up card after measuring it on a real agent.
- A tab whose answer must be typed (its free row): no button answers it and a typed reply is refused, so it still needs
  the computer. Follow-up card: typing into the free row from a page, once Escape and the free row are measured.

## Checked
- New engine/chat.multiquestion-10769.test.js (captures plus a second tab built from the first) and
  server.multiquestion-10769.test.js (a typed digit is not pressed; a page press of Submit is; a stale press of Submit
  after the answers changed is not); the #10763 tests that
  pinned "no buttons on several questions" updated; every test file naming the reader, the press or the close run.

## Weakest premise
That a digit on a question tab answers it and opens the next, and that "1" on the Submit tab submits (the card's
description of 2.1.345, not a key press I watched myself). If a digit only moved the highlight, the after-read would
show the same tab and the press is reported unconfirmed, never as answered; nothing is typed into a free answer, since
a highlighted free row is refused before any key.
