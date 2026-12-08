# kosmos#10422 slice 2: the card shows the fallback while it lasts

Slice 1 (PR #10441, branch reportback-10422) tells a Windows session when reporting comes back on. This slice is the
card half of the card's "Done when": the agent's card showed the fallback in the meantime.

## The call

- **Engine** (`engine/status.js` `reportsOffFields`): a Windows Claude card of ours carries `reportsOff: true` while no
  report from the agent's CURRENT run has been recorded.
  - The current run is the newest token minted for the agent (`sendertoken.newestMint`, new, read only). Windows mints
    one token per run (`win32create.mintForRun`) and retires it when the run ends.
  - A report counts when it was recorded no earlier than 5 s before that mint (two clocks on one machine) and names no
    other run's instance (a report with no instance counts by its time).
  - A run younger than 60 s is not marked: its startup report is still on its way, and every launch would otherwise
    flash the mark.
  - Only for `isWin32Pane && cardRunnerOf === 'claude'`: the report hook that says OFF is the Claude Code hook. Absent
    (not false) everywhere else, so every other card is byte-identical.
- **Page** (`web/index.html`), in the page's own words (#3729: no engine sentences on cards):
  - `stateReadAttrs`: a `data-reports="off"` mark and a hover sentence on the state pill, joined into the pill's one
    title with its other sentences.
  - `stateCopyOf`: an idle card reads "Not reporting", the word kosmos#9422 already uses for an idle agent whose turns'
    reports are not arriving. Calm, like that word. A working card keeps "Working" and the hover says why.

## Rejected

- The hook telling the board it is off: it cannot reach the board, which is the whole case.
- `win32sessions.at` as the run's start: it also moves on /clear (#2669).
- Reusing kosmos#9422's `reportsMissing`: it needs a launch row in the record and a turn the board saw, and this case
  has neither (the startup report is the one that failed).
- A new pill word or colour: a new word needs a design review; "Not reporting" already means this.
- Adding the new test to `tools/windows-tests.js` ALSO: slice 1 edits the same lines. The file is named
  `*.win32-*` so the job's name rule selects it.

## Weakest premises

- That the newest minted token is the current run. A mint that failed (`tokenBecause`) leaves the previous run's token
  newest, so a report from the new run (no token, so refused anyway on Windows) never arrives and the card is marked:
  correct, since that run cannot report.
- That a launch's mint lands within 5 s of its first report's time. Both are written by this machine's clock.
- The 60 s grace: a startup that reached the board but whose report took longer than 60 s to record shows the mark
  briefly.

## Tests

- `engine/reportsoff.win32-10422.test.js`: no report, grace, a report from this run clears it (CONTROL), a report from
  before the run or naming another run does not count, the slack, no token, the newest token wins, a source pin, and an
  END TO END through `snapshot()` with the #5949 Windows roster (a Gemini card is not marked; a recorded report clears
  the mark).
- `web.reportsoff-10422.test.js`: the hover and mark, one title with the pill's other sentences, CONTROL (absent, false,
  a non-boolean), the idle word (source pin), no em dash.
- Mutants, each red: grace removed, instance check removed, slack removed, time check removed, hover removed, data mark
  removed, card wiring removed, Claude-only guard removed.
