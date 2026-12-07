# agywin-9809: engine/agystatus.test.js on Windows (kosmos#9809)

**Finished looks like:** the #9809 review-4 test in engine/agystatus.test.js passes on Windows (Mona Lisa's red on
PR #10319, job 146408265146) and still passes on a Mac and Linux.

**Cause:** on win32 `runners.resolveBin` finds the agy binary only under the name agy.exe, so the test's fake binary
named `agy` was never found; and the test forced the platform to darwin, which made the Windows run take Mac paths.

**Change:** the fake is named agy.exe on win32, and the test sets the darwin platform only when not on Windows.
Test only; no product code.

**Rejected:** skipping the test on Windows (the in-flight logic it guards runs there too).

**Weakest premise:** that the fake's name and the forced platform are the whole Windows difference. Not measured on
Windows; Mona Lisa's next Windows run is the measurement.
