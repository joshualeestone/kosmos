# kosmos#10210: print-roots called the Keychain sign-in "the real one" from its name alone

## Finished looks like

- On a sandbox whose agents' HOME is not the account's, `tools/print-roots.js` no longer counts the Keychain
  item as shared. Run plainly it says CANNOT TELL and how to find out; with `--read-keychain` it makes the
  read Claude Code makes and says what it found.
- Where the read finds the item, or the agents' HOME is the account's own, it is still flagged.

## Measured (this Mac, 2026-12-06)

`/usr/bin/security find-generic-password -s 'Claude Code-credentials' -w`: with a sandbox HOME, exit 44 and
0 bytes; with the account's HOME, exit 0 and the item (bytes counted, never printed). No Keychain dialog
in either (no SecurityAgent process). The new flag run for real in a sandbox environment printed the
"none" note and did not count the row.

## The change

`tools/print-roots.js`
- `readKeychainItem(home, item, env, run)`: that read, under the given HOME. `{ bytes }` (0 for exit 44),
  or `{ error }` (found but empty is an error, not "none"). The item is counted from the buffer and the buffer
  wiped; it is never made a string, returned or printed; stderr is not read.
- `KOSMOS_PRINT_ROOTS_SECURITY_BIN` names a stand-in program, for tests. Its answer comes back marked, and the
  row never takes a marked answer as a reading: it says CANNOT TELL, names the program and what it answered.
- The darwin row in `report()`:
  - plain, agents' HOME is the account's own: flagged, as before (said as not read);
  - plain, any other HOME: `unknown` (CANNOT TELL), naming `--read-keychain`;
  - `--read-keychain` (`opts.readKeychain`): found is flagged with the byte count; no answer is `unknown`
    with why; not found is a note and is not counted ONLY when the control, the same read with the account's
    own HOME, finds the item from this session. Without that (the control finds nothing, or the agents' HOME
    is the account's own) nothing found is `unknown`.

`tools.print-roots-9942.test.js`: four existing expectations that pinned "SHARED 1 on every Mac sandbox"
now pin the new plain reading; three new tests (the row's outcomes with a given read, the read's own
answers, and the command line with a stand-in program). No test reads the real Keychain.

## Calls

- The read sits behind a flag. The tool has a tested rule (round 9 of #9942): run plainly, it starts no
  process. `--probe-tmux` is the precedent.
- Rejected: making the read on every run. It breaks that rule, and it runs a Keychain read from every test
  and every caller.
- Rejected: plain run says "none" for a sandbox HOME. That is one Mac's measurement turned into a claim, the
  card's own weakest premise. CANNOT TELL is what a plain run knows.
- Rejected: a note in place of CANNOT TELL for the plain run. A note does not reach the verdict line, and
  a Mac whose keychain search does not follow HOME would then read clean while sharing the sign-in.
- Weakest premise: that "the agents' HOME is the account's own" means the read finds the account's item.
  Reasoned from the measurement, not read; the row says so and names the flag.
- Would change my mind: a Mac where a sandbox HOME's read finds the item. Then the plain CANNOT TELL was
  right and the flag shows it; nothing to change. Or a Keychain dialog from the flagged read: then the flag
  must go and the row stays CANNOT TELL.

## Cost, said plainly

Every plain Mac sandbox reading now carries one "could not be decided" where it carried "SHARED 1", and
exits 2 where it exited 1. Callers that read the exit code: none in the repo (searched tools/, engine/,
docs for print-roots).

## Review round 1 (fixed)

- A leftover `KOSMOS_PRINT_ROOTS_SECURITY_BIN` naming a script that exits 44 read "none" with no sign of it: a
  stand-in's answer is now never a reading. The command-line test therefore shows the wiring (flag, HOME, the
  answer reaching the row, the item never printed, also in --json); the three outcomes are shown with a given read.
- Exit 0 with nothing printed (an item found, empty) was "none": it is no reading.
- The count made two string copies of the item: it is taken from the buffer, in bytes.
- With the flag and the account's own HOME, an answer that is no reading said "not read here": undecided now.
- Wording: the plain row says "Not read in this run" before the one measurement; a stale comment corrected.

## Review round 2 (fixed)

- "Nothing found" had no positive control: from a session that cannot reach the login keychain (ssh, locked)
  every HOME reads "not found", and a sandbox would have read "none". The control read above closes it. So
  the flag reads the real item once (counted, wiped) when the sandbox read is empty. Run for real on this Mac:
  the note with "(the control)", no Keychain dialog.
- The note said the agents "cannot make a model call": narrowed to the Keychain sign-in, and it names the
  other routes it says nothing about.
- A reader that throws ended the report: it is no reading now. Text handed back by a caller's run is counted.
- Left, and said: a found item whose access list excludes `security` could raise a Keychain dialog. Not seen on
  this Mac in either read. The usage header says to answer Deny, and the row then reads CANNOT TELL.

## Review round 3 (fixed; no blocker, no path to a false "none", no path that prints the item)

- The product-environment control could not fail once a throwing reader became "no reading": it now counts
  reads and looks in both lists. Linux the same.
- A control read that failed was worded "finds nothing either": it now says the control gave no answer, and why.
- A HOME that is not a full path is never read with: undecided, said as that.
- The usage header warns against Always Allow, and says the read is given up after 5 seconds.
- Left: where a read under another HOME finds an item, the row calls it "the real one". If that HOME had a
  keychain of its own the item could be the sandbox's. Over-reporting, the safe direction; not shown possible.

## Review round 4: nits only (no blocker, no warning)

- The note now says "started with that HOME"; the header says each read has its own 5 seconds.
- Asked: does the real read write under a HOME that has no Library folder? Measured: both sandbox homes the
  real read ran against are still empty.
- Left: a stand-in control answer is a case the code cannot reach (kept as a guard on the rule); the test
  helper hides the Mac row for every caller of it.
