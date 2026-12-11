# realshots-7840: the iPhone app's native screens against a real throwaway board, on a hosted Mac (#7840, #7842, #8626)

Splinter, 12-05 15:41: no simulator boot on the dev Mac; can the shots run in CI on a hosted Mac? If yes, a
workflow_dispatch job, and close the three cards on its artifacts.

## Measured on main before deciding
- ios.yml already runs UI tests on macos-latest (job `ui`, sample board). A hosted Mac can boot a simulator.
- The cards are about NATIVE screens (agent Profile's Instructions and Skills, Files, the provider switch). The
  sample board cannot show them: its Files is static, and #7840 was a real board's answer.
- shoot-app.sh's KOSMOS_STORE_SHOTS build points only the WEB view at the throwaway board. BoardClient has no
  address override: its run asks Kosmos+ for the Macs, so native screens never reach a test board.

## Decision
A Debug-only switch, KOSMOS_DEV_BOARD_URL, beside the KOSMOS_SAMPLE_* ones (compiled out of Release): BoardClient's
run admits that address as the one computer, without asking Kosmos+; the app starts signed in. No proxy is needed
(an earlier draft of this plan had one): the throwaway board is fully sandboxed, so it asks for no token, and the
simulator shares the runner's loopback address. One UI test class, run only when the switch is set, taps to each screen and attaches shots.

## Rejected
- The KOSMOS_STORE_SHOTS build: its tab bar is the old five-tab one (todayTab true), so shots would not be the app.
- A sample-board extension: the cards need a real board's answers.
- Signing the simulator in to Kosmos+: spends codes, and puts a test account's session on a CI runner.

## Weakest premise
That the native screens work with the board token in place of a phone's Mac session cookie. Tested first in the
job; if it fails, the cards stay needs-event and the job's log says what stopped it.

## After the first hosted run (12-06) and one blind review before the second

- The first run failed in the build: devBoard was one chained expression the compiler gave up on. Now plain statements.
- Review (Sonnet, read for what would fail the next run; nothing was run on a simulator): the workflow's env moved to
  the top level (tools/test-ci-created-url-6742.sh was red on it); the simulator runtime is capped at the selected
  Xcode's SDK as ui-sample.sh does; CODE_SIGNING_ALLOWED=NO dropped, as the working UI job does not pass it; the test
  now asserts the cannot-read line is absent on the working board; the board wrapper cannot hang on a stop.
- The switch's safety was read: nil in Release, set only by a launch variable, nothing stored.
- Before a pull request: remove the temporary push trigger, and list RealBoardUITests wherever kosmos#9815's guard
  wants every UI test class once that guard is on main (it skips without the address, so it is safe in any list).

## After the third hosted run (12-10, 48704805737, green)

- It settled #7840: Ada's own instructions and skill on her Profile, no cannot-read line.
- It did NOT settle #7842, though it was green. The page reads once when it opens and again only on a pull, so nothing had
  asked the board after the stop; and that card's change is about a board that answers with an error, not a silent one.
- Now: a pass-through in front of the board answers the file list with a 503 and words; the test pulls to refresh; a count
  from the pass-through must show the phone asked, for the 503 and again after the stop.
