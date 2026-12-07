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
