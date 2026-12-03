# bcphone2-0843: the other two page checks of 0.8.43 cut 2's FAILED list

Cut 2's page runner summary: `FAILED: render-streak-6160 render-agent-files-3614 render-dm-phone-718 render-newlook-4470`. The first two are fixed by #9784. This branch fixes the other two, for the same reason: kosmos#9608 part 2b made the board's phone narrow AND touch, and both checks opened phone widths without touch.

- render-dm-phone-718: hasTouch at its four phone SIZES (375 to 430); the WIDE 900/1280 arms stay mouse windows. No isMobile, so scrollbars are still shown, as the header requires. It failed at 375x667 (pics=1).
- render-newlook-4470: Ice Cream Kitty's line from phonetouch-9783 (f51f65ec5c), touch for the narrow arm of the 1280/390 loop. Kitty ran it alone: PASS first try; on d588108c33 it was red twice with a 30 s click timeout.

Out of scope: the rest of the touchless phone-width opens (kosmos#9783). The reader that missed two of the four: kosmos#9785.

Weakest premise: that dm-phone's 393/412/430 arms, which passed without touch, still pass with it. CI's page job on this PR runs the whole check before the merge.
