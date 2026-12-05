# removereply-7451: a Windows removal or restart says why its stop failed

Card: kosmos#7451. PR #9377 (merged, in 0.8.39) made win32stop refuse to taskkill a pid that is the board itself or the
process that started it, and note every stop in the board log. Left open on the card: the person-facing half. The
callers in engine/remove.js kept only whether the stop worked, so the person read a bare "could not shut it down".

## What changes
- `sessionOps('win32')` (engine/remove.js) keeps a person-facing reason for the last close that failed, chosen by flags
  win32stop now sets on its failures:
  - `ownPid` (the refusal): its sentence, reworded for a non-technical reader: "Kosmos found the wrong program listed
    for it and did not close anything; if this keeps happening, restart Kosmos by opening it from the Start menu, or by signing out of Windows and signing
    back in" (the Windows wording web/index.html already uses).
  - `windowsRefused` (taskkill failed with a reason from Windows, such as access denied): "Windows would not let us
    close it". `childRefused` (with /T, only something in its tree was refused): "Windows would not let us close part
    of it", and "may still be going". `taskkillUnclear` (a timeout, or no reason): "We asked Windows to close it and did not get a clear
    answer", and "may still be going". taskkill's own text stays in the board log.
  - `stillRunning` (the look-again found it): no sentence, since "still going" already says it.
  - `unknown` (the running agents could not be read): "We could not check what is running on this computer", and the
    sentence before it says "may still be going" instead of "is still going".
- Only a flagged failure says anything; a reason win32stop adds later reaches nobody until it is flagged and worded.
- "may still be" (not "is still") whenever we do not know: the list could not be read, the pid it gave was ours, or
  taskkill gave no clear answer; and before every close, so a close that throws never reads as "is still".
- `windowsRefused` reads the line naming OUR pid (with /T a child's refusal is not ours, as reasonOf does, #9373),
  and never its "no running instance" (ours already gone), which can sit beside a child's refusal.
- `closeWhy` adds that reason as its own sentence (capitalised, one full stop) after the removal's "could not shut it
  down" and the restart's "could not close its window". One sessionOps object per call, so no reason leaks between
  removals. The Mac's tmux close has no reason and its sentences are unchanged.

## Rejected
- A bracket inside the existing sentence: taskkill's reasons carry brackets of their own.
- Matching win32stop's sentences by text in remove.js: a rewording there would silently re-show it. Flags instead.

## Tests (engine/remove.win32-restart-3431.test.js, engine/win32stop.test.js)
- A removal and an async restart refused as our own pid: red on main; no taskkill runs. Controls with the pid not ours
  run the taskkill.
- taskkill fails (removal and async restart): the plain line, no ERROR/PID text.
- Still there after the kill: "still going" once.
- The running agents could not be read (removal and async restart): "may still be" (red with the `unknown` flag removed).
- A taskkill timeout (removal and async restart): not called a refusal, "may still be".
- With /T, only a child refused: "part of it", "may still be going".
- closeWhy: none, a reason with and without its own full stop.

## Not covered
- That run 107's board loss was this stale-pid case is a hypothesis; a board log line beside a loss would confirm it.
