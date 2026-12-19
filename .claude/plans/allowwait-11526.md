# allowwait-11526: the Allow list UI test survives one tap that iOS cancels (kosmos#11526)

`AllowListUITests.testEveryComputerIsListedAndAskedOneByOne` missed its 5 s wait once, on 2026-12-19, and passed on the
retry. In the last 56 finished ios.yml runs I read (2026-12-17 to 12-19) that was 1 of 42 tries.

## What happens, measured

- A longer wait alone does not fix it: on hosted Macs (run 50489887806) the test failed once in three runs with a 20 s
  wait, and neither row had changed.
- A probe (run 50497193135) recorded every touch the app's windows received. In 230 taps, 4 were lost. Each reached the
  app, in the right place, and iOS cancelled it (touch phase "cancelled", not "ended"), so the button rightly did nothing.
  Every tap that worked lasted under 0.07 s; every cancelled one over 0.16 s.
- So a second probe (run 50510714447) asked whether Skip drops a longer press, which a person could meet. It does not: 21
  presses of 0 to 0.8 s (0.04 to 0.81 s as the app saw them) all ended normally and all acted.

What cancelled the four is not known. A stalled hosted Mac is the likely cause. No app change.

## The change, in the test only

- One spare tap for the whole test, both appearances together, used only while both rows are unchanged. A Skip that always
  needs two taps needs them in light and in dark, so it still fails.
- The wait is 20 s instead of 5. A passing run is no slower.
- A run that used the spare prints a UI-NOTE for this card, which ui-sample.sh keeps in the CI log and ui-flaky-count.sh
  counts. A failure gives the words of both rows.

## Rejected

- A second tap whenever the first does nothing: it would hide a Skip that needs two.
- Leaving it to the runner's retry: that passes too, but repeats the whole test and says nothing of why.

## Weakest premise

That the cancel comes from the simulator and not from something the app does. Four cancelled touches were recorded, and
neither probe shows what caused them. Two of the four were back to back, so one spare will not save every run; the
runner's retry is still there for those.

What the spare would hide: any fault that costs one tap in a run, such as a Skip that needs two taps in only one
appearance, or one that loses the first tap after install. Before, the first failed both tries and the second was marked
FLAKY; now both pass, and the UI-NOTE is the only sign. If it shows in nearly every run, look for a real fault.
