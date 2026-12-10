# qhself-10676: the installed queue copy updates itself

Addresses kosmos#10676.

## Why

Agents run the heavy-run queue through an installed copy, `~/.cache/claude-handoffs/queued-heavy.sh`. Nothing updated it. The #5923 check moves the shared lib checkout to origin/main, and refuses the move if the installed copy could no longer call the new lib, but it never replaces the copy itself. On the fleet's validation Mac the copy was from 11-27, so #10645 (the hold behind an announced cut or promote) and #10661 (refusing an unknown option) reached nobody until a hand reinstall on 2026-12-10.

## What changes

`tools/queued-heavy.sh` gets `_qh_self_update`, called under the lib lock right after `_qh_lib_check`. It replaces the installed copy with origin/main's `tools/queued-heavy.sh` only when all of these hold:

- this run is the installed copy (`-ef` against `BASH_SOURCE[0]`);
- the lib is the default shared checkout (no QUEUED_HEAVY_LIB, no #5446 fallback), and its queue files on disk match origin/main's: the files in this copy's `QH_QUEUE_FILES` and in the new copy's (read from its blob, since a newer copy may load a lib file this one does not know), so the copy matches the lib it will load. The lib's commit does not need to be origin/main: a merge that changes only the script leaves the lib unmoved, and that is the common case;
- the installed path is a plain file, not a link;
- its content is a version origin/main once had (`git log --raw -m --full-history` blob ids). A copy edited by hand, or installed from a branch commit that never reached origin/main, is a deliberate choice: it is said and left alone (a branch commit that later lands in origin/main's history, as a rebase merge lands every commit, counts as a main version and is replaced);
- origin/main's copy differs, its blob id checks out, and it parses under `/bin/bash -n` (the bash the script re-executes under, not the one first on PATH).

The queue-file list is one variable, `QH_QUEUE_FILES`, read by both the #5923 check and this one.

The new text comes from git's object, is written beside the copy with the old mode, the old copy is kept as `.bak` (written to a new file and moved, since an installed copy is often mode 555 and so is its `.bak`), and an `mv` replaces it. A waiter that has already re-executed itself (the `--queued-args` step at the top) keeps reading the old file, because bash holds the old inode open. One whose re-exec lands after the swap runs the new copy with the args file the old copy wrote, so that file's format must stay readable across versions (said at the exec). The current run goes on as the old copy; the next run starts the new one. The old copy is copied aside first and its blob id checked against the one that passed the checks, so a copy installed by hand while the update runs is refused, not overwritten (a window remains between that check and the swap). One line says it happened, with the command to put the previous copy back and keep it: a `queued-heavy.sh.hold` file beside the copy stops every update until it is removed (otherwise a restored copy, being a main version, would be updated again on the next join). When this run is the installed copy, its lib is the default checkout, and the copy differs but is not replaced, one line gives the reason, at most once per 10 min for the same pair of versions (a stamp beside the copy). Every join still tries again, except that a refusal because the copy is no main version is kept in that stamp with the origin/main commit it was measured on, so the history walk (under the lib lock) runs again only when origin/main moves. The mode is read with perl, then GNU `stat -c`, then BSD `stat -f`, and the update is refused if no octal mode comes back or chmod fails.

## Not changed

- The lib move rules (#5923), the fetch (#10628 slice 3), and every other path.
- A machine that never runs the installed copy (nothing runs this code there), and a run with QUEUED_HEAVY_LIB set or on the #5446 fallback: the copy is left as it is, and nothing is said.
- A regression merged into tools/queued-heavy.sh reaches every machine's installed copy at its next join; `bash -n` is the only gate on the new text, and the brake is `.hold` plus the restore command in the one line printed (which a waiter in another pane may never read). This is the trust the queue already gives the lib's cut-guard.sh, which it sources from origin/main.
- A stale origin/main in the lib (a fetch skipped or failed) refuses a copy installed from a newer main commit as from elsewhere: the safe direction, and the line says why.
- A shallow lib checkout would refuse an older main version as installed from elsewhere (the history walk cannot see it). That is the safe direction.
- Other installed helpers under `~/.cache/claude-handoffs/` (not measured).
- The first update on a machine still needs one hand install of a copy that has this code. After that, a merge to the script arrives on the next join whose lib has origin/main's queue files.

## Tests

`tools/test-queued-heavy-4977.sh`, twenty arms on the #5923 fixture, whose origin/main carries two versions of the script (this file, and this file plus a line):

- An installed copy at the older version, with the lib moved to origin/main: it is replaced by origin/main's, said, and the run runs.
- A second, script-only merge (lib behind origin/main, its queue files matching) updates it again, over the read-only `.bak` the first update left, keeping mode 555.
- The `.bak` holds the old copy, the mode is kept, and no temp file is left.
- The next run, already origin/main's, says nothing.
- Control: the repo copy run on the same setup never writes the installed copy.
- With QUEUED_HEAVY_LIB set (even to the same checkout), the installed copy is never written.
- A hand-edited copy (no main version) is left alone, and the line says why; the same refusal is not said again within 10 min (the stamp keeps the history verdict), and an 11-minute-old one is (control).
- A lib whose queue files differ from origin/main's (the check did not move it: a machine claim present) leaves the copy alone, said, and the run runs. With the claim gone, the next join updates it, though that refusal was said under 10 min ago: the stamp limits the line, never the retry.
- An origin/main copy that does not parse is not installed, and nothing is left beside it.
- A link at the installed path is not replaced, said.
- A newer main copy whose `QH_QUEUE_FILES` names a lib file the lib does not have at main's version is not installed.
- origin/main's copy whose `QH_QUEUE_FILES` line cannot be read is not installed; nor one whose list holds a glob character.
- A copy that changes between the checks and the swap (a `cp` on PATH alters the copy it keeps aside) is refused and left as it is; so is an update whose `chmod` fails.
- A `.hold` file stops the update and is named; with it removed, the next join updates (control).

The full file passes: 274 OK. Mutants, each red on its arm: no call; no main-history check; no queue-file check; no parse check; no link check; no is-the-installed-copy check; a direct `cp -p` onto the `.bak`; no default-checkout check; no hold check.
