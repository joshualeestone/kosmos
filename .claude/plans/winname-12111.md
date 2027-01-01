# winname-12111: an attachment whose name Windows cannot hold fails to store on a Windows board

Card: kosmos#12111 (nightly Windows run of the unselected test files red on main e9073749b1).

## What the red was

`server.roomfiles-12071.test.js` stores an attachment named `x) -> everyone: [kosmos] fake`. On Windows the rename of
`.upload.part` into `x) -> everyone: [kosmos] fake` fails with ENOENT, because `:` and `>` cannot be in a Windows file
name. `engine/attachments.js` `safeName` strips separators and control characters only.

Per the card's three ways out (a real Windows bug, a test to fix, a Mac-only arm to skip), this is a real Windows bug:
on a Windows-hosted board, any attachment named with `< > : " | ? *` (easy from a Mac or a phone), or named like a device
(`CON`, `nul.txt`, `COM1`), fails to store.

## The call

`safeName` applies the Windows rules only on Windows: those seven characters become `_`, trailing dots and spaces go
(the disk drops them anyway), and a device name gets `file-` in front (as `record.json` already does).

Rejected:
- The same rules on every platform: the stored name is also the name people see (`rec.name = s.name`), so a Mac board
  would rename what it shows, and an older file would be found only through the `storedAsIs` fallback, which misses
  names that older builds also changed in other ways.
- Skipping the arm on Windows: hides a bug a person can hit.
- Keeping the original name in the record and only the disk name cleaned: larger change to every lookup, for a name
  Windows users could not type anyway.

Weakest premise: no Windows board already holds a file whose name the new rule changes. True for `< > : " | ? *` and
device names (Windows could never create them). A stored name ending in a dot or space was already stored without it by
the disk, and `safeName` now also drops it, so the lookup name matches the disk name where before it relied on Windows
folding the two.

## Tests

- `engine/attachments.test.js`: the Windows form of each rule, controls (`console.txt`, an ordinary name), idempotence
  (a stored name is run through `safeName` again on each read), the non-Windows form unchanged, and a store-and-read of
  `plan: v2?.md` with the rules on.
- `server.roomfiles-12071.test.js`: each exact expectation names its Windows form too; `KOSMOS_TEST_WINDOWS_NAMES=1`
  runs them on a Mac. The file now mentions win32, so tools/windows-tests.js selects it for the PR-level Windows job.
- Mutant: removing the character rule turns 2 unit arms and 1 room arm red.
- Focused: the attachment tests (191 pass) and the meta sweep (335 files, 8640 tests, 0 fail).
