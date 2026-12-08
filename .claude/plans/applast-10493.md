# applast-10493: the board's report carries how the Mac app's last run ended (kosmos#10493, slice 1 of 3)

## Why
#10445: Josh's laptop needed a force quit of the Kosmos app just after a wake. The board's check-ins never stopped, and nothing we hold says what the app was doing. A stuck main thread and a window with no way home both fit every record. kosmos#10493 adds the record that tells them apart.

## The three slices
1. **This PR, the board:**
   - `engine/remote-report.js` reads `<Kosmos home>/app-last.json` and adds `appLast` to the standing report.
   - Fixed values only. No file, or no valid exit, sends nothing.
2. **kosmos-relay:** `coordinator/src/macremote.rs` keeps `appLast` (`one_of` per field, a bounded `at`). Until then the coordinator drops the key it does not know, so this slice is safe first.
3. **native-app/main.swift:** writes the record.
   - While running: the main thread's stall (a background timer that times a no-op on the main queue), a script ping to the page, own or other computer, and time since the last wake.
   - At launch: an uncleared `running` becomes `exit: unclean` in app-last.json.
   - Waits until the hosted-Mac jam (#9889) allows a native-app PR.

## The record (pinned in the test; the app and the coordinator take the same lists)
`app-last.json`: `{ exit: clean|unclean, main: ok|stalled-5s|stalled-30s|stalled-120s, page: ok|stalled, window: own|other, sinceWake: under-1m|under-10m|later|none, at: <seconds, whole minute> }`

## Calls
- **Off-list values:** a field off its list reads `unknown`, and an exit off its list sends no `appLast` at all. Exit is the field the record exists for, so without it the rest means nothing.
- **Where the file is read from:** from `installRoot()`, the installed Kosmos home the app also uses (`~/.local/share/kosmos`). A source checkout or worktree reads nothing, so a developer's app run never reaches the report.
- **Bounded reads:** at most 4096 bytes, and `at` from 2026 to an hour past now, on a whole minute, so a corrupt file costs nothing and carries no other data.
- **Never throws:** the module's existing promise holds. Any failure sends no `appLast`, and the report builds as before.

## Rejected
- **Sending the app's log lines:** free text is what #4277 stopped, because hostnames and paths leaked through every scrubber.
- **Having the board time the app:** the board cannot see the app's main thread or its page.

## Weakest premise
That the app's record will use these exact values. They are pinned here first, so slice 3 must match them, or it changes this test in the same PR.

## Tests
`engine/remote-report-applast-10493.test.js`:
- a full record, and no record as the control (every other field identical);
- an exit off its list, other fields off their lists, and extra keys;
- the bounds on `at`, and text that is not a JSON object;
- the read from a folder: missing, present, and over the size cap (valid JSON padded with spaces, so only the cap refuses it);
- a non-installed board reads nothing.

Mutants: dropping the size cap and dropping the list check each go red.
