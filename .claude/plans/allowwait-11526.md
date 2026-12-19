# allowwait-11526: the Allow list UI test survives one tap that iOS cancels (kosmos#11526)

`AllowListUITests.testEveryComputerIsListedAndAskedOneByOne` missed its 5 s wait once, on 2026-12-19, and passed on the
retry. In the last 56 finished ios.yml runs I read (2026-12-17 to 12-19) that was 1 of 42 tries.

## What happens, measured

- A longer wait alone does not fix it: on hosted Macs (run 50489887806) the test failed once in three runs with a 20 s
  wait, and neither row had changed.
- A probe (run 50497193135) recorded every touch the app's windows received. In 121 taps, 1 was lost. That tap reached the
  app, in the right place, and iOS cancelled it 0.1 s later (touch phase "cancelled", not "ended"), so the button rightly
  did nothing. The app stood still for 4.1 s just after. The next tap worked.

So Skip never got a finished tap. The likely cause is the overloaded simulator. No app change.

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

That the cancel comes from the simulator and not from something the app does. One cancelled touch was recorded, and the
probe saw only touches, stalls and Skip's action, so it does not show what caused the cancel.

What the spare would hide: any fault that costs one tap in a run, such as a Skip that needs two taps in only one
appearance, or one that loses the first tap after install. Before, the first failed both tries and the second was marked
FLAKY; now both pass, and the UI-NOTE is the only sign. If it shows in nearly every run, look for a real fault.
