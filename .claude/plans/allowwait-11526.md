# allowwait-11526: the Allow list UI test survives one tap that iOS cancels (kosmos#11526)

`AllowListUITests.testEveryComputerIsListedAndAskedOneByOne` missed its 5 s wait once, on 2026-12-19, and passed on the
retry. In the last 56 finished ios.yml runs I read (2026-12-17 to 12-19) that was 1 of 42 tries.

## What happens, measured

- A longer wait alone does not fix it: on hosted Macs (run 50489887806) the test failed once in three runs with a 20 s
  wait, and neither row had changed.
- A probe (run 50497193135) recorded every touch the app's windows received. In 121 taps, 1 was lost. That tap reached the
  app, in the right place, and iOS cancelled it 0.1 s later (touch phase "cancelled", not "ended"), so the button rightly
  did nothing. The app stood still for 4.1 s just after. The next tap worked.

So the tap is lost to an overloaded simulator, not to Skip. No app change.

## The change, in the test only

- One spare tap for the whole test, both appearances together, used only while both rows are unchanged. A Skip that needs
  two taps needs them in light and in dark, so it still fails.
- The wait is 20 s instead of 5. A passing run is no slower.
- The log says when the spare was used, and a failure gives the words of both rows.

## Rejected

- A second tap whenever the first does nothing: it would hide a Skip that needs two.
- Leaving it to the runner's retry: that passes too, but repeats the whole test and says nothing of why.

## Weakest premise

That the cancel comes from the simulator and not from something the app does. One cancelled touch was recorded, on a
starved Mac, with no app event beside it. A fault that loses a tap only now and then would be hidden by the spare, as it
already is by the retry; the log line is there so it can be counted.
