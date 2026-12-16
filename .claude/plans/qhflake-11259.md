# qhflake-11259: the quiet-hours route tests end quiet hours on the clock, not in real time

Card: kosmos#11259 (Mona Lisa, 2026-12-16). Two tests in `server.quiethours-11233.test.js` failed in a full validation
on a busy Mac and passed alone.

## Cause

Nine tests set quiet hours to end 300 to 2,500 ms ahead in real time, posted answers over HTTP, then slept past the
end. When posting took longer than the margin, quiet hours were over before the answer landed (or before the test marked
a Mac in use), so the answer went at once and the assertion failed.

## Change (test file only; no product code)

- Every test that waits for the end now sets quiet hours to end 60 s ahead (`AHEAD`) on the module's clock.
- `endQuiet()` moves the module's clock 10 ms past the end and calls `phonenotify.quietRecheck()`, so the hold ends at
  that moment, as the existing "computer slept" test already does with a clock jump.
- `endQuiet({ macInUse: true })` marks the Mac in use on the new clock before the recheck; otherwise its last poll would
  read 60 s old, past `MAC_IN_USE_FRESH_MS` (20 s).
- `shift` is reset after each test.
- The push-at-end test sets the reply window to 60 s for itself (restored after): with the 1.5 s window a slow
  machine could let the next answer fall outside it, and the test would then pass with the end push's time wrong.
- The Mac-in-use test checks straight after `endQuiet` (which is synchronous) and has the Mac show the answer at once,
  so the 600 ms Mac hold cannot fire first; the repeating "in use" timer is gone.
- Something that must happen on a timer is waited for by polling (`until`, up to 5 or 10 s), never by a fixed sleep:
  the "computer slept" test's wake (it keeps its 50 ms tick, which is what it tests), the hold's own end timer (a new
  test: the clock moves to 50 ms before the end and the hold re-arms), and the icon-number recount.
- Other checks of a push that went follow `endQuiet()`, a reply or a settings change directly. They hold because those
  sends are synchronous in this file (no icon-number source is set, so `go()` sends at once); the short waits before
  them are padding. A test that sets an icon-number source must poll instead. Fixed waits otherwise show only that
  something did NOT happen, plus the push-at-end test's two 150 ms waits, which only separate three times.
- "the gates at the end" and the Mac-in-use test also assert the hold ended, so neither can pass with quiet hours
  never ending.

## Why the push-at-end test still tells the two answer times apart

The reply window compares `now - r.at`, and `r.at` is when the end push went, on the jumped clock; the "person wrote"
check compares against the answer's own `madeAt`, taken before the jump. So `between` (before the jump, after ada's
answer, before kai's) still separates ada's time from kai's.

## Proof

- Posting slowed by 1 s (a wait added before every post, in a throwaway copy): the new file 17 of 17 (the timer test
  included: it moves the clock from where it stands after the reply, not from the earlier setting); the old file
  (origin/main) 9 of 16 fail, including both from the card.
- Behaviours broken in `engine/phonenotify.js`, each turns its own test red: the end push sent with the end time
  instead of the answer's; no Mac chance at the end; the person having written ignored; the hold never waking early
  (the "computer slept" test); no icon-number recount on hold; the end timer always waiting the 5-minute wake (the new
  timer test).
- The file: 17 of 17, about 4 s a run.

## Not done

Other test files that time quiet hours or the reply window in real time were not changed; this card names this file.
