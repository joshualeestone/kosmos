# flakes-10736: kosmos#10736 and kosmos#10737, two Windows CI flakes (Splinter 12-10 23:40)

## #10736 (remote.test.js, Forget against a start that never returns): already fixed, closed
The red (run 48424507515) tested 603117373b, which lacks kosmos#10631's 545953eb46. That commit already made the
test check ORDER (start hangs until released; Forget must answer before start-done). No change here.

## #10737 (connect.test.js, the abandonment clock): cause measured, test fixed
- Measured: a 900 ms stall at browser-open (2100 ms held instead of 1200) gives the CI red: the 2000 ms clock runs out
  before the test sees the pasted screen, the phase is STUCK "expired", and the awaiting-code wait times out after 3 s.
- Fix: until() takes an optional describer (which wait, how long, last phase seen). The test retries a missed window
  (STUCK by the expiry before awaiting-code, and only after the whole budget has passed) with the budget doubled,
  2000/4000/8000, every interval scaled; the same pattern as the .part test (kosmos#5727).
- Decided: retry, not a wider window. A wider final window would let a restarted clock pass. Weakest premise: a stall
  inside the final 0.7B window after the transition can still flake it (the old risk, narrower).
