# chattests-9856: the #8055 return tests can fail, and the client's retry counters are tested

Cards: kosmos#9856 (three of the chat-stays-open UI tests for kosmos#8055 could not fail on the simulator) and
kosmos#9863 item 2 (the client's own retry counters had no test). Sits on top of chatdrop-8055 (pull request #9883).

## What finished looks like
- Each of the three fix tests in `WarmReturnChatUITests` (the returns through Kosmos+ not answering and the brief wait,
  and the chat opened during the first connect) fails when the page-keeping rule is switched off, and passes with it on.
  "Switched off" differs by test: for Kosmos+ not answering it is the rule from before kosmos#8055 (page kept only in
  the brief phases); for the brief wait and the first connect it is no page kept at all. So the brief-wait test guards
  the older behaviour and is not proof of the kosmos#8055 fix.
- The client's retry counters under a held chat are driven through the client itself in the logic suite: counted,
  reset by Try again, reset by the board answering, and the give-up; each check fails on a client broken on purpose.

## How
- Debug builds only, and only with `KOSMOS_SAMPLE_AGENTS=1`: the Agents tab reports what page is under an open chat
  (`BoardClient.samplePage(open:list:)`), and two marks show it to a UI test: `sample-page-under-chat` (value "list"
  or "screen") and `sample-page-swapped` (appears once the page under an open chat has ever been the connection
  screen, and stays for the launch).
- The three fix tests and the plain return read the marks. The chat staying open is still checked.
- `ios/LogicTests/main.swift`: two cases, a refusal (403) through five tries, the give-up, a further step, Try again,
  and the board answering with the give-up standing; and Kosmos+ down (503) through twenty tries with no give-up.

## Not covered, and said in the test file
- The chat's "Not updating" line: it is drawn only after the chat's own reads fail three times, and the sample
  chat's reads never fail.
- The Today and Tasks tabs ask the same function; only Agents is marked.
- The marks report what the Agents tab decided to draw, not what is on the glass, and mean one column only: in two
  panes the list has its own column and the mark for a swap says nothing useful.

## Proof so far (on the branch before its rebase onto #9883's head; see kosmos#9856 and kosmos#9863)
- The class 5 of 5 with the fix as it is; each of the three tests failed with the matching piece switched off.
- Four on-purpose breaks of the client each fail the counter checks (7, 4, 1 and 2 checks).
