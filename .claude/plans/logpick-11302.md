# kosmos#11302: the log-folder wall test picks the oldest log file

## Why
The test picked a system log file when it loaded and read it later. It took the first name, which in the log store is the
oldest file, the next one macOS removes. Two full validations, on two Macs, went red on it for
an unrelated change.

## Finished looks like
- The search takes the file written to last, whatever its name (names count up in one folder and down in another).
- The test searches right before its control reads, and once more if that read fails or
  gives nothing.
- A control that still fails says what `head` said.
- A file removed between the search and the read is covered by a test. No file at all still skips, and says so.

## Weakest premise
That a removed file was the cause of those reds: the failure did not name it. The fix also prints the reason next time.

## Not changed
The wall itself, and what is asserted behind it. Test file only. `inside` still reads the file the control just read.
