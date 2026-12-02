# twomacs2-9670: iPhone sign-in with several computers (kosmos#9670, the phone half)

Josh 2026-12-01 20:04/20:06, after the build 78 walk: the phone allowed on one computer, then asked a second computer
by itself with nothing saying there were two. Full plan: card comment 7332514928; shared look: 7332824265. The Mac half
is PR #9683. Stacked on Angel's #9624 head ef3b0ae8b0 (Splinter 12-02 03:11) to ride TestFlight 80; rebased onto main
when #9624 merges.

## Finished means
On the sample board with two computers, a fresh sign-in lists both, asks one at a time with a spinner and the code,
checks a row after its allow, then asks the next; an offline one reads "Offline, ask later" and blocks nothing; Continue
opens a computer that allowed and nothing asks another by itself. Settings > Kosmos+ lists each computer with Ask on
one not yet allowed. A cloud computer that needs a fresh sign-in reads "Sign in again to use it".

## Slices (all on this branch)
1. BoardLogic: `Board.allowRows`, `allowDone`, the per-row states and words; LogicTests with mutants.
2. a. BoardClient `askEachComputer`, one knock at a time. b. SignInView list (`allowListSteps`), ContentView wiring.
   c. AllowListUITests on KOSMOS_SAMPLE_SIGNIN=allowlist; Skip at 44 pt. d. A sign-in asked again shows the list, and one
   computer's no no longer ends the screen.
3. Settings > Kosmos+ computers list (`settingsAllowRows`, `settingsCanAsk`, `askOne`), SettingsComputersUITests.
6. `AllowState.signInAgain` for a cloud computer that wants a fresh sign-in.

## Rejected
Asking every computer at once (Josh asked for one by one); auto-admitting the others once one allows (each computer keeps
its own Allow); a separate one-computer screen (one look to learn).

## Weakest premise
That knocking at a computer's gate shows the request on that computer only (relay kosmos#6407), read, not watched with
two real computers. The real two-computer check stays open on the card.

## Added in the challenge loop
- The list runs apart from the app's own screen (phase): its asks report through a sink, and each run carries its own
  token, so a start(), stop(), new run or account change never leaves a row spinning or writes into a newer list.
- The account change caused by the sign-in itself asks the list again (it used to stop it before the first read).
- None allowed and a computer asleep: the list reads the computers again (15 s, doubling to two minutes) and asks one
  that woke. A failed read retries on the same backoff; a 401 or 403 is not retried.
- Ask again replaces a list still running; a return to the front asks a list that has stopped.
- Settings: the computer the app is in reads allowed; a Settings Ask whose read fails says Not answering.
- Deferred, on the card: with none allowed, Continue opens the app as today (comment 7341598667); Skip cannot take the
  request back off the computer (7341736526).
