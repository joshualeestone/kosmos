# kosmos#10422 slice 2: the card shows the fallback while it lasts

Slice 1 (PR #10441, branch reportback-10422) tells a Windows session when reporting comes back on. This slice is the
card half of the card's "Done when": the agent's card showed the fallback in the meantime. **It is stacked on slice 1**
(it reads slice 1's mark), so its PR opens after #10441 merges, rebased onto main.

## The call

- **The signal is the hook's own state, not a guess.** Slice 1's hook writes a `.reportoff` mark in its throttle folder
  when it tells a session at its start that reporting is off, and removes it when it tells that session reporting is on
  again. On Windows the board runs on the same computer as its agents' hooks, and the mark is named from the run's agent
  token (the hook's throttle key, `'a' + sha256(token)[0..16]`), which the board holds. So:
  - `engine/kosmos-report-hook.js`: `defaultThrottlePath()` (the one place the default folder is named, used by main)
    and `reportOffMarkFor(token, dir)`, exported.
  - `engine/sendertoken.js`: `newestTokenOf(name)`, the value of the agent's newest token (its current run).
  - `engine/status.js` `reportsOffFields`: `{ reportsOff: true }` while the newest token's mark exists. Only for
    `isWin32Pane && cardRunnerOf === 'claude'` (the Claude Code hook is the one that says OFF). Absent (not false)
    everywhere else, so every other card is byte-identical.
- **Page** (`web/index.html`), in the page's own words (#3729: no engine sentences on cards):
  - `stateReadAttrs`: a hover sentence on the state pill, joined into the pill's title.
  - `stateCopyOf`: an idle card reads "Not reporting", the word kosmos#9422 already uses for an idle agent whose turns'
    reports are not arriving. Calm, like that word. A working card keeps "Working" and the hover says why.

## Rejected

- **Round 1's version: the newest minted token as "the current run", marked until a report from it was recorded.** A
  resumed run (crash restart, board restart) gets a fresh token and sends no startup report, so every resumed agent was
  marked falsely after the grace; server-written rows (an operator's clear) cleared it falsely; a late report from an
  older run marked it falsely. Reading the hook's mark has none of these: the card shows exactly what the session was
  told.
- The hook telling the board it is off: it cannot reach the board, which is the whole case.
- Reusing kosmos#9422's `reportsMissing`: it needs a launch row and an observed turn; this case has neither.
- A new pill word or colour: "Not reporting" already means this, and a new word needs a design review.
- Adding the new test to `tools/windows-tests.js` ALSO: slice 1 edits those lines. The file is named `*.win32-*`.

## Weakest premises

- **Only the newest token counts** (round 2): an older token can outlive a run that ended without retiring it, and its mark must not pin the current run. Two live runs at once (rare) show only the newer one's state.
- **That the board and the hook resolve the same temp folder.** Both use `os.tmpdir()` for the same Windows user (the
  board starts its agents). A board started with a different TEMP than its agents would never see a mark: the card
  would show nothing, the old behaviour, never a false mark.
- A run whose mint failed has no token, so its hook keys the mark by ppid and the board cannot find it: not marked.
- A run resumed by the supervisor gets a new token, so slice 1's mark under the old token is not seen (that run's
  token is retired) and that session is neither told ON nor marked. Recorded on the card as a slice 1 follow-up.

## Tests

- `engine/reportsoff.win32-10422.test.js`: a held token's mark marks the card (CONTROL: none, no field); another
  agent's mark and a retired run's do not; no token; the board's mark path is the hook's; a source pin; and an END TO
  END: the real hook run as a Windows agent says OFF (board down), the real `snapshot()` shows reportsOff, a Gemini
  agent with the same mark is not marked, the hook says ON (board up) and the card clears.
- `web.reportsoff-10422.test.js`: the hover and mark, one title with the pill's other sentences, CONTROL (absent,
  false, a non-boolean), the idle word (source pin), no em dash.
- Mutants, each red: the mark check removed, the Claude-only guard removed, the card wiring removed, the hook writing
  to another folder, the wrong agent's tokens, the hover removed, only the first token read (not the newest).

## Round 3 changes

- **A recorded report clears the card, not only the hook's prompt.** The hook removes its mark only at a prompt the
  board records, so an agent whose heartbeats and turn ends got through again would read "Not reporting" until its
  next prompt. `reportsOffFields(name, report)` now also returns {} when the latest recorded row names the current run's
  instance and was recorded at or after the mark's mtime. A row naming another run, or none (a server-written row), does
  not count. The hover is "...until its reports arrive again" in effect: "It clears when its reports arrive again."
  Weakest premise: the mark's mtime (written by the hook) and the report's time (written by the board) come from one
  computer's clock; a report a moment before the mark's mtime does not clear it, the safe direction.
- **Exact name first.** Token files are keyed by safeKey, which folds case, so `newestTokenOf` prefers tokens recorded
  under the exact name and uses unnamed (older) ones only when none is.
- "Not reporting" sits before "Not started yet" on purpose (a session told OFF before its first turn).
- Mutants added, each red: the report clearing removed, the instance match removed, the after-the-mark check removed,
  the exact-name preference removed.

## Round 4

- The END TO END test waits until the clock is past the mark's mtime rather than a fixed 20 ms (Windows ticks
  coarsely).
- Deferred: a session resumed on the same token shows "Not reporting" until its first report. The session still holds
  its OFF notice then, and the hover says it clears when reports arrive: the safe direction, by design.
- Deferred: the per-snapshot token read and stat per Windows Claude card. Small, never throws; a cache is not worth its
  own staleness rules yet.

## Round 5

- **Phone and CLI words:** `engine/cardlabel.js` (the second copy of the page's words, for the iPhone, `kosmos report
  show` and diagnostics) says "Not reporting" for an idle reportsOff card too; cardlabel-5959 lists three cards for it.
- **Any report of the run since the mark clears it, not only the latest row:** `selfreport.reportedByRunSince` scans
  the record's tail (read only while a mark stands), so an operator's clear after the run reported does not bring the
  mark back. Weakest premise: a run whose report has scrolled out of the 64 KB tail reads as not reported (marked), the
  safe direction.
- **Hover:** "Kosmos did not get reports from this agent when its session started, ..." The hook also writes the mark
  when the board refused or did not record the report, where the board was reachable, so it no longer says "could not
  reach".
- Mutants added, each red: the tail scan removed, the cardlabel line removed.
