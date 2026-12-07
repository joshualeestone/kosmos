# winrest3-9689: the Windows nightly's two red files on main (kosmos#9689)

Run 47636826940 on main ae15c60fc8 (scheduled, 12-06): 8 of 10 shards green, two red, one file each.

| file | what Windows said | cause | fix (test only) |
|---|---|---|---|
| engine/agystatus.test.js | mode: actual 438 (0o666), expected 384 (0o600) | Windows has no owner-only mode bits | the mode line runs where the mode exists; the whole-write, no-temp-file line still runs everywhere |
| server.export-10088.test.js | each zip name but the last ends with \r | Python's print writes \r\n on Windows, the test split on \n | split on \r?\n |

Neither is a product fault: the file is written the same way and the zip holds the same names.

## Finished looks like
server.export-10088.test.js green in a windows-rest run on this branch (47752166870), and no new red there.
engine/agystatus.test.js now names win32, so tools/windows-tests.js selects it for the Windows job of every pull
request (review 1): its proof is this pull request's own Windows job, not the nightly.

## Rejected
Adding the files to a Windows skip list: both tests check real behaviour that Windows also has (the status note, the zip's contents).

## Weakest premise
That 0o666 on Windows is only the missing mode bits and not a file that really is readable by other users of the machine. Node reports 0o666 for any writable file on Windows whatever its access list, so this test cannot tell either way there; privacy on Windows comes from the folder (kosmos#9623), which this test does not read.

## Rebase onto main, 12-07 11:45 CST (pool parked the head on a conflict)

- `engine.boardauth.win32-928.test.js`: main already retries the sandbox removal there (Angel's #10269, `removeTree` from test-support), which is this branch's change for that file by another route. Resolved by taking main's file whole; this branch no longer touches it.
- `server.musewriter-7535.test.js`: main already carries the same fix (from winmuse-7535), so the rebase dropped it with no conflict.
- Left on the branch: `engine/agystatus.test.js`, `server.export-10088.test.js`, `test-support.file-summary-reporter-10135.test.js`. Their tests pass on the rebased head (11, 10, 5), and so does the dropped file's (6).
- Two more changes stay on the branch beyond the two red files above, both from later iterations (see the proof): `engine/agystatus.test.js` names its fake agy `agy.exe` on Windows (a file with no extension is not runnable there) and runs the #9809 test as darwin off Windows, since `supported()` is false on Linux; this is the same pair #10354 made, which is why #10354 closed as a duplicate. `test-support.file-summary-reporter-10135.test.js` passes its reporter as a `file:` URL, since a bare Windows path with a drive letter is read as a module name. Their Windows proof is this pull request's Windows job.
