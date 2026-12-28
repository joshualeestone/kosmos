# textsizewhy-11525

Card: kosmos#11525 (TextSizeUITests flaky first try).

Run 52071192341 failed its first try on "the row's value at the default" with no word on what the row read.
One reading, not measured: resetIfNeeded had returned just before, and it returns early only when it sees
the default, so the row may have read the default and then lost it, or vanished, within 15 s.

Change: both default-value asserts go through a new helper, atDefault(row, in:), which on a miss prints
TEXTSIZE-TREE (app.debugDescription) and fails with what the row reads, the same shape as the step checks.
Diagnostic only: no wait, timeout or behaviour changes.

Check: the whole ios/KosmosUITests target typechecks (swiftc -typecheck, iphonesimulator SDK), with a broken
copy as a control. Not run on a simulator (none on the fleet Mac); the CI iPhone UI job runs it (ui-ready).
