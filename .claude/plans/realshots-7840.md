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
run admits that address as the one computer, without asking Kosmos+; the app starts signed in. A small proxy in
the job gives the simulator that address and adds the board's own token to each request, as the screen at the
computer sends it. One UI test class, run only when the switch is set, taps to each screen and attaches shots.

## Rejected
- The KOSMOS_STORE_SHOTS build: its tab bar is the old five-tab one (todayTab true), so shots would not be the app.
- A sample-board extension: the cards need a real board's answers.
- Signing the simulator in to Kosmos+: spends codes, and puts a test account's session on a CI runner.

## Weakest premise
That the native screens work with the board token in place of a phone's Mac session cookie. Tested first in the
job; if it fails, the cards stay needs-event and the job's log says what stopped it.
