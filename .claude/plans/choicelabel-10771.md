# choicelabel-10771: a long choice is whole on its button, or says it is not

Card: #10771. Built on #10763 (its reader of the newer Claude Code layout).

When a choice is too long for its row, Claude Code goes on in the next row at the indent the description has. Both
readers of the question took the first row as the choice, so the button lost the last words with no sign of it.

## Call
- Claude Code wraps at words, so if the next row's first word would have fitted on the row above, that row ended there on
  purpose. The label is every row down to the first such end. With no such end it cannot be told: the first row and "…".
- How wide a row may be comes from the rule drawn right above the question (the window's width), less 3. chat.questionIn
  hands that width on, because the page reads the question alone and the key path reads the whole screen, and a press is
  refused unless both give the same label.
- Rejected: reading colours (the capture has none); always adding the next row (it is usually the description); taking the
  labels from the agent's hook report (it arrives on another path and may be missing or older than the screen).

## Known limit
A whole choice that happens to fill its row, above a description with line breaks of its own, draws exactly the screen a
two-row choice does. The description's first line is then added to the button's words. The number pressed is still right.

Three smaller ones: a space is lost when a row is full to the edge and the two words at the break are together longer than a
row (a long address); two long choices that read the same up to a "…" get no buttons, as before this change; and a Japanese choice with a space
in it, broken at that space in a narrow window, can still read as ended there (2 of 95 widths drawn).

Japanese and Chinese get more "…" than other languages, because a break between two of their characters looks like any other.

## Weakest premise
That both layouts keep wrapping at words with the margins measured here (2.1.337 and 2.1.341, every width from 36 to 130, and some to 200).
If a later version wraps differently, the failure is a cut label or a description added to one; the number pressed is still right.

## Finished when
A two-row choice is whole on its button, or ends in "…", in both layouts and in a narrow window, and the press still sends
the same number to a real agent.
