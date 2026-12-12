# consentlines-10903: the board shows up to 24 lines in each company consent list (was 12)

Card: kosmos#10903 (Splinter via Liu Kang, m9821). Board half only. The coordinator half (a test that refuses a 13th served line) waits until the Saturday coordinator restart window has ended.

## Finished means

- `engine/orgenroll.js` `LINES_MAX` is 24; `LINE_MAX` stays 300.
- A new test shows 12, 13 and 24 report lines are shown whole and keep the company's hash, and 25 are cut to the first 24 with no hash echoed. It fails on main (control: 0 of 2 pass with the old 12).
- The one existing test that pinned 12 (`#5531 review 1`) now pins 24. It still serves 40 lines, so it still proves the list is bounded.
- Nothing else changes: the page draws the lines it is given (`web/index.html` has no count), and the hash rules in `servedHash` are untouched.

## Why 24 and not something else

- No company serves more than 12 lines today, so this changes no screen and no hash now. It gives boards room before the coordinator ever needs a 13th line.
- 24 doubles the room and keeps the guard: text from outside stays bounded (24 x 300 characters per list).
- Rejected: removing the cap (unbounded outside text on the screen and in the record); keeping 12 (the next line silently stops every board's reports).

## Weakest part

This only helps once boards have updated. Nothing here measures how many boards are still on 12. The coordinator test (the card's second half) is what makes whoever adds line 13 ask.
