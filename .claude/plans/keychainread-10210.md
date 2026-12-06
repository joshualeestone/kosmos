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
  or `{ error }`. The bytes are counted and wiped; stderr is not read. `KOSMOS_PRINT_ROOTS_SECURITY_BIN`
  names a stand-in program, for tests.
- The darwin row in `report()`:
  - plain, agents' HOME is the account's own: flagged, as before (said as not read);
  - plain, any other HOME: `unknown` (CANNOT TELL), naming `--read-keychain`;
  - `--read-keychain` (`opts.readKeychain`): found is flagged with the byte count; not found is a note and
    is not counted; no answer is `unknown` with why.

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
