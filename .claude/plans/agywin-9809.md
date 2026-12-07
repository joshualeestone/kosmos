# agywin-9809: engine/agystatus.test.js on Windows (kosmos#9809)

**Finished looks like:** the #9809 review-4 test in engine/agystatus.test.js passes on Windows (Mona Lisa's red on
PR #10319, job 146408265146) and still passes on a Mac and Linux.

**Cause:** on win32 `runners.resolveBin` accepts the name agy but finds only a runnable file, and a file with no
extension is not runnable there, so the test's fake binary named `agy` was never found.

**Change:** the fake is named agy.exe on win32. The review-4 test also now sets the darwin platform when not on
Windows: the check is offered only on a Mac and on Windows, so on Linux it is answered before any run and the test
would not exercise the in-flight path. Test only; no product code.

**Rejected:** skipping the test on Windows (the in-flight logic it guards runs there too).

**Weakest premise:** that the fake's name and the forced platform are the whole Windows difference. Not measured on
Windows; Mona Lisa's next Windows run is the measurement.

## 12-07, the pull request's own Windows job (shard 4)

It ran the file's other tests on Windows for the first time past the #9809 one, and one more was red: the #9796
review 2 test asserts the remembered file's mode is 0o600, and Windows reports 0o666 (438). Windows has no POSIX
mode bits, so the assertion is made off Windows only, the form five other private-file tests in engine/ already use.
What the file guards on Windows is unchanged: the rename and no temp file left beside it are still asserted.

