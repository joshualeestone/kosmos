# publiclog-9901: the Mac app's system-log lines are readable on a person's Mac

Card: kosmos#9901 (Addresses, the log half). Found 12-06: this Mac's 0.8.49 to 0.8.50 staging update restarted the app
on its own at 11:11:26 CST, and the restart line (#9908's noteRelaunch, through logToSystem) was written, but the unified
log kept its text as `<private>`: `logToSystem` used `NSLog("%@", s)`, whose argument macOS redacts.

## Finished looks like
A line written through `logToSystem` on a real Mac reads in `log show` as its text, not `<private>`.

## Built
- native-app/main.swift: `import os`; `logToSystem` writes `os_log("%{public}@", s)` instead of NSLog, then logLine as before.
- The #5311 dictation error line (error domains and codes) wrote NSLog directly; it goes through logToSystem now, so it
  is readable too, and main.swift has no NSLog left. Its error domains pass the same ASCII filter as the download
  line's (logSafeDomain). It is now written on every end, our own stop included, where before the harness file got
  only the error ends.
- The back-from-Settings line names the pane from a fixed pair (mic, speech) rather than the string the page sent.
- native-app.applog-5481.test.js: asserts the public os_log form, no NSLog in main.swift, 11 callers (10 before main added the #10116 idle-restart line), and the fixed pane
  pair; each assertion was perturbed and goes red (the runs are named in the commit messages).

## Why public is safe
logToSystem takes only fixed words, states, times and versions (#5481). The test already pins its callers (11 since main added the #10116 idle-restart line, each
checked by content) and keeps logLine, which carries the tokenized board URL, out of the unified log. The voice-ended line is pinned
whole. The back-from-Settings and speech-permission lines may add only their listed values (state names, event
kinds, numbers); the test fails on any other.

## Measured
- A scratch program logging both forms on this Mac: `os_log("%{public}@", s)` reads as its text, `NSLog("%@", s)` as
  `<private>`.
- The app compiles with the release command line (swiftc -target arm64-apple-macos<floor> -O).

## Not measured
The new app's own lines on a real update: the next update after this ships shows it.

## Weakest premise
That no caller of logToSystem will ever pass a person's data. That is guarded by the existing caller count and
content test, not by this change.

## Side effect
#5481's microphone lines and #5311's dictation error line were redacted the same way, so they become readable too.
