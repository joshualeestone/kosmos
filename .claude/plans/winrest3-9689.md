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
