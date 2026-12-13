# navteardown-10870: the nightly full browser-check run is not green on main (kosmos#10870)

## What the 12-12 nightly (run 49001086216, 662d5790bc) said
- render-membertold-8938: four "options are left as they were" checks, failing on both attempts. The check expected
  "OpenAI" after #10892 renamed the option to "OpenAI (ChatGPT)". Baron fixed it in 91cc2a2c2a (12-12 15:26 CST), which
  is in today's run's commit (6b3c5b0adc). Nothing to do here.
- render-mobilenav-4823: "no page errors", three WebKit "due to access control checks" cut-offs of /api/status,
  /api/tips and /api/setup-guide on remote.test. The #10886 timing line says they came 2548 to 2556ms after a light
  remote.test page opened, with no Log out click on that page. So the #10226 window around LO1's reload never covered
  them.

## Call
The likeliest source is the reduced-motion arm (R1)'s teardown. Three light remote.test WebKit moments can print "no Log
out click on this page" at about 2.5s: R1 closing (on this Mac its shut starts 1848ms after OPENED_AT, the same stamp
the nightly's 2548ms counts from), the LO1 page before its click, and any light page during open()'s reload. The other
light pages close after 12s. Closing a page probably cancels its polls the same way a navigation does (not reproduced
here, see below). So the cut-off window also opens when a page's teardown starts (`unroute`, which `shut` and the final
cleanup both call). Those are counted apart ("at teardown N", with every kind of page (at most 11), how many each, and the
first one's age after open), so a night with any names the kinds of page; a night with none says nothing either way.
A red one now names its phase (below).

Rejected: dropping "no page errors" for WebKit, or ignoring the message at any moment. Either would hide a real
cross-origin failure or a cut-off in the middle of an arm.

Also considered: open() reloads every page once it is first idle, which also cuts off polls about the same time after
opening. That is less likely (the reload waits for the network to go quiet) but not ruled out. So the failure text now
also says which phase each cut-off came in: "in open()" while open() is still loading the page, or "arm +Nms" for
how far into its arm (review round 1).

No page may have more than 6 at teardown (a check fails past that), so the wider window stays a diagnostic rather
than a mask for a teardown that really breaks (review round 6).

## Weakest premise
This Mac's WebKit never reports these cut-offs, not even with the polls held in flight at teardown, so the source is
inferred from timing, not reproduced. If the next nightly is red again with "no Log out click" and an age that is not
teardown, the source is elsewhere, and the phase in the failure text says whether it was open()'s reload or the arm
itself.

## Measured
- A page error with the board's own cut-off message, thrown once teardown starts: ignored and counted at teardown with
  the change (4); red "no page errors" without it, with the same "no Log out click on this page" text as the nightly.
- The same message for another origin, at teardown: still red.
- The unmodified check: 173 of 173 on this Mac (174 with the bound check added in round 6).
- The bound check: 7 distinct own-address cut-offs faked at every WebKit page's teardown fails it ("7"); 3 passes.
