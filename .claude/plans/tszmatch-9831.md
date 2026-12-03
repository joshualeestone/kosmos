# kosmos#9831: the text size preview is the size of a real message

## What was wrong

Josh, 2026-12-03: in Settings, Text Size, the preview at "100% (default)" showed bigger text than a real message in
his conversations.

## Measured (computed styles)

| | at 100% | at 87.5% | at 125% |
|---|---|---|---|
| a direct message's words (`#d-dmthread .msg-bd`, painted by `paintTalk`) | 13px on 18px | 11.375 on 15.75 | 16.25 on 22.5 |
| a room message's words (markup placed in `#pj-room`, not a painted room) | 13px on 16px | 11.375 on 14 | 16.25 on 20 |
| the preview bubble (`.tsz-b`), before | 15px on 21.75px | 13.125 on 19.03 | 18.75 on 27.19 |

The same at 1280 and 393 wide. The preview carried its own number (`.9375rem`, line height 1.45).

## The fix

`:root { --msg-text-size: .8125rem; --msg-text-leading: 1.125rem; }`, read by both the direct message's words and
the preview. The message rule used to take its size by inheritance from body (the same 13px); writing it out changes
nothing a real message draws. The preview keeps its own arithmetic (the saved scale taken out, the picked step put
in) around the shared values.

## Decisions

- **The preview matches a direct message.** It is the surface the report compared against. A room has the same size
  and 2px less line spacing, so the preview does not match a room's spacing. Not changed here: making rooms and
  direct messages agree is a design decision about rooms, not about the preview.
- **A custom property, not a shared class.** The preview must draw the step being picked, not the one saved, so it
  cannot simply be a `.msg-bd`; it needs the same numbers inside its own calc.
- **The smaller preview at 100% is the fix** (design review, Mona Lisa: approved as built; the empty room in the box
  stays, it holds the buttons still while the text grows).

## The check

`docs/browser-checks/render-tsz-preview-match-9831.js`: at each of the five steps, at two widths, the preview's
computed size and line height equal a painted direct message's, with the step saved and with it only picked. Its
control: each step gives the real message a different size. Run on the commit before the fix, it failed at every
step and nothing else failed.

## Not done

- Rooms and direct messages still differ in line spacing.
- Not looked at in the Mac or iPhone app shells; the rule is the same page.
