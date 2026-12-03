# bcphone-0843: the two page checks railkeep-9608 missed

The 0.8.43 re-cut (pin 11e314dc12) stopped at 03:51 in step 3, the page layer. The suite was green. Two checks failed twice each:
- render-streak-6160, "remote 390: the K mark is hidden there" (the mark showed)
- render-agent-files-3614, "[light 412] the Files block is on screen" (it was not)

Cause: kosmos#9608 part 2b (railkeep-9608) made the board's phone narrow AND touch (PNAV_PHONE_MQ and six @media rules). Both arms opened a phone width with no touch, so they got the desktop layout. The board is right; the checks were stale.

Fix: the phone-width arms of these two checks get touch emulation (hasTouch; the streak check also isMobile, as its own open() helper does), the change railkeep made in its other checks. The 1400 and 760 arms stay mouse windows.

Out of scope, by Splinter's agreement: the other 98 literal and 59 variable phone-width opens without touch. They all passed this cut, so they cannot stop it, and changing them tonight could. They are kosmos#9783, to read arm by arm.

Weakest premise: that hasTouch gives (pointer: coarse) / (hover: none) in Chromium, which these checks launch. Railkeep's checks rely on the same; CI's page job on this PR runs both checks and proves it.
