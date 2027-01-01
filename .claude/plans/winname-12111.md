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

Weakest premise: no Windows board already holds a file whose name the new rule changes. True for `< > : " | ? *` (no
Windows path form can hold them). Not true for every device name or trailing dot or space: Node's long path form can
create `CON.txt` or `notes.` literally, so an older board may hold one. If it does, every read still
finds it through the `storedAsIs` fallback, and the one path builder without that fallback (`ownFile` in server.js, the
task activity's attached-file path) now goes through `storedIn` too.

## Tests

- `engine/attachments.test.js`: the Windows form of each rule, controls (`console.txt`, an ordinary name), idempotence
  (a stored name is run through `safeName` again on each read), the non-Windows form unchanged, and a store-and-read of
  `plan: v2?.md` with the rules on.
- `server.roomfiles-12071.test.js`: each exact expectation names its Windows form too; `KOSMOS_TEST_WINDOWS_NAMES=1`
  runs them on a Mac. The file now mentions win32, so tools/windows-tests.js selects it for the PR-level Windows job.
- Mutant: removing the character rule turns 2 unit arms and 1 room arm red.
- Focused: the attachment tests (191 pass) and the meta sweep (335 files, 8640 tests, 0 fail).

## Review round 1 (sonnet)

- BLOCKER: `server.attachment-stream-6734.test.js` expected the old Windows form (`file-record.json.`); it now names both
  forms. The same check found an older emoji-length arm in `engine/attachments.test.js` that would go red on Windows.
  Every test file that loads attachments (34 files, 977 tests) now passes with the Windows rules on and off.
- A long device name changed on a second pass: the device prefix now comes before the 160 cut, the trailing strip after.
- Device forms with spaces before the extension (`CON .txt`) and `CONIN$` / `CONOUT$` are prefixed too.
- `ownFile` (server.js) reads through `storedIn`, so it finds what every other read finds.
- On Windows a name is also capped at 240 UTF-16 units (255 is the disk's limit; 160 emoji were 320).

## Review round 2 (opus)

- MAJOR: the cut or the trailing strip could uncover a bare device name (`CON` and 157 spaces and `x`; `nul` and a
  non-ASCII space), which changed on a second pass. The device check now runs again after the strip. Inputs added, plus
  a seeded 20,000-name fuzz arm that asserts no Windows form changes on a second pass (it failed before the fix).
- The plan's "could never create" sentence was wrong for device names; corrected above.
- Not from this branch: outside Windows, `safeName` already changes on a second pass for a name cut to end in a space
  (`"a".repeat(159) + " b"`). The `storedAsIs` fallback finds those files; left as it is, to keep Mac and Linux names
  unchanged.
