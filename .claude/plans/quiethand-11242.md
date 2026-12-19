# quiethand-11242: the "already waiting when quiet hours start" tests move the clock by hand

Card: kosmos#11242 (comments of 2026-12-17, 12:05 and 12:07 UTC). Two of its tests in
`server.quiethours-11233.test.js` failed on a busy CI Mac (main 5e24468426) and passed alone.

## Cause

The tests set quiet hours to start one real second ahead (`START = 1000`) and sent one to four answers over HTTP before
that. On a busy machine the answers took longer, so quiet hours had already begun. The same shape was in five tests, not
only the two that failed; four of them fail with the delay used under Proof, and the fifth sends only one answer. The gathering window (3 s) was also real, so the next limit was close behind.

## Change (test file only; no product code)

- `byHand()` holds the module's clock still (`phonenotify.setClock`) and the test moves it: a minute before quiet hours,
  just past their start, just past their end. Each answer moves it 10 ms, so no two are made at the same moment.
- A frozen clock alone is not enough: the gathering window and a Mac's hold are real timers, so a slow answer could
  still lose to them. `byHand()` makes both long (40 and 20 minutes) and the test fires them itself. It asserts that
  exactly one such timer is waiting, so a test cannot pass because nothing was armed, and one the module cancelled is
  never fired.
- The "switched on and off inside a window" test used the same 3 s window and is moved too. The last #11242 test only
  needed quiet hours to be on, so it uses the existing `quietEndingIn(AHEAD)`.

## Rebased over kosmos#11434 (2026-12-18)

Main fixed the same five tests for a loaded Windows runner in kosmos#11434 (`quietStartingOnCue()`): replies are made
ten minutes before the module's clock reaches quiet hours, so the start of quiet hours can no longer be crossed, and
fixture steps check that the real gathering window (3 s) and Mac hold (2.8 s) have not run out before `begin()`. It
touched only the five tests this branch rewrites and nothing else in the file, so the conflict is resolved to this
branch's version of them. Kept because the real timers still race on a slow runner, measured on 2026-12-18 on Mortals
with every answer slowed by 0.7 s before and after its post (the #11242 tests only, 7, three runs each):

- main's file: 2, 3 and 2 failures. Each run: "fixture: the gathered one joined too early" (the message Windows CI
  printed on kosmos#11434) and "fixture: kai's gathered answer went before quiet hours began"; once also "the push at
  the end did not wait for the window", in the one test kosmos#11434 left on the 3 s window.
- this branch: 7 of 7, three times.
- At 0.3 s both pass 7 of 7. Rejected: keeping both helpers (two ways to do one thing in one
file). Weakest point: `byHand()` replaces `global.setTimeout` for the test's length, so a timer of 19 to 40 minutes
armed by anything else in that window would be counted; the "exactly one timer" assertion turns that into a red, not a
false pass.

## Proof

Run in a scratch copy on Mortals, the #11242 tests only (7) unless said:

- Every answer slowed by 0.7 s before and after its post: the old file fails 4 of 7, with the two messages CI printed
  among them; the new file passes 7 of 7.
- Six rules broken one at a time in `engine/phonenotify.js` (a gathered push ignores quiet hours; a push held for a Mac
  ignores them; a passed answer joins; the order of answers ignored; a late answer not counted; the window ignored):
  each turns the same tests red in the new file as in the old one.
- The whole file: 24 of 24.

## Not done

- The waits of 2.6 s in the last #11242 test (the icon number's settle time) stay as they were. They did not fail, and
  quiet hours there have a minute of room.
- The full suite was not run here: no heavy runs during the 0.8.64 cut.
