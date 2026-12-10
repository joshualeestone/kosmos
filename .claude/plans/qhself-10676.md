# qhself-10676: the installed queue copy updates itself

Addresses kosmos#10676.

## Why

Agents run the heavy-run queue through an installed copy, `~/.cache/claude-handoffs/queued-heavy.sh`. Nothing updated it. The #5923 check moves the shared lib checkout to origin/main, and refuses the move if the installed copy could no longer call the new lib, but it never replaces the copy itself. On the fleet's validation Mac the copy was from 11-27, so #10645 (the hold behind an announced cut or promote) and #10661 (refusing an unknown option) reached nobody until a hand reinstall on 2026-12-10.

## What changes

`tools/queued-heavy.sh` gets `_qh_self_update`, called under the lib lock right after `_qh_lib_check`. It replaces the installed copy with origin/main's `tools/queued-heavy.sh` only when all of these hold:

- this run is the installed copy (`-ef` against `BASH_SOURCE[0]`);
- the lib is the default shared checkout (no QUEUED_HEAVY_LIB, no #5446 fallback), and it now sits exactly at origin/main with no local change to the file, so the copy matches the lib it was written for;
- the installed path is a plain file, not a link;
- its content is a version origin/main once had (`git log --raw` blob ids). A copy installed from a branch or edited by hand is a deliberate choice: it is said and left alone;
- origin/main's copy differs, its blob id checks out, and it parses (`bash -n`).

The new text comes from git's object, is written beside the copy with the old mode, the old copy is kept as `.bak`, and an `mv` replaces it. A waiter already running the old copy keeps reading the old file, because bash holds the old inode open. The current run goes on as the old copy; the next run starts the new one. One line says it happened, with the command to put it back. A copy left alone also gets one line with the reason.

## Not changed

- The lib move rules (#5923), the fetch (#10628 slice 3), and every other path.
- A machine that never runs the installed copy (nothing runs this code there).
- Other installed helpers under `~/.cache/claude-handoffs/` (not measured).
- The first update on a machine still needs one hand install of a copy that has this code. Every later merge then arrives by itself.

## Tests

`tools/test-queued-heavy-4977.sh`, eight arms on the #5923 fixture, whose origin/main carries two versions of the script (this file, and this file plus a line):

- An installed copy at the older version, with the lib moved to origin/main: it is replaced by origin/main's, said, and the run runs.
- The `.bak` holds the old copy, the mode is kept, and no temp file is left.
- The next run, already origin/main's, says nothing.
- Control: the repo copy run on the same setup never writes the installed copy.
- A hand-edited copy (no main version) is left alone, and the line says why.
- A lib left behind origin/main (a machine claim present) leaves the copy alone, said.
- An origin/main copy that does not parse is not installed, and nothing is left beside it.
- A link at the installed path is not replaced, said.

The full file passes: 262 OK.
