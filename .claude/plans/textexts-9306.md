# textexts-9306 (kosmos#9306)

**Problem.** In engine/startimports-5774.test.js, the "#5774 route 3 review 4" arm skips on Windows as a whole (POSIX_GUARD: it runs the macOS guard through its seam). The arm also held `assert.equal(si.TEXT_EXTS.size, 106, ...)`, which is platform-neutral. The file is in the Windows job (ALSO), so Windows had stopped running that count.

**Change (tests only).** The count is moved into its own test, "#5774 route 3 review 4: the text extensions are 2.1.296's", with no skip. The arm keeps everything else, and its POSIX_GUARD skip, under a title without the count.

**Measured.** On the Mac the file is 16/16 (15 before, with the count inside the arm). Changing the expected 106 to 107 turns the new test red. windows-tests-1777 is 24/24. The PR's Windows job runs the file (it is in ALSO), and its log is read for the new test.

**Weakest premise.** None of substance: the assertion and its message are unchanged, and only where it lives changes.
