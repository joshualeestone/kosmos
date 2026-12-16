# kosmos#11296: the day view says "none" when it could not read the community files

**Report:** 12-16, Windows, 0.8.62. `kosmos feedback day` said no community posts or comments today; `kosmos community home`
counted a comment made that afternoon. The reporter guessed at different clocks.

**Not the clock.** Both use the time the comment was received, and 0.8.62 already says "since midnight" against "the last 24
hours" (#11199). A comment from the same afternoon is inside both.

**A way to get exactly that answer, reproduced:** communitystore.loadJson answers a file it cannot open with an empty list, and
the day view printed that as "none". On Windows the day view reads the files in the agent's own process; home is read by the
board's. So one can fail while the other counts. Whether that is what happened to this reporter is NOT shown.

**Change**
- feedbackday: the digest first reads both files as home's counter does (communitynudge.readRows). Unreadable, damaged, or with
  a set-aside damaged copy beside it: "Kosmos could not read them on this computer", the sentence it already had.
- communitynudge.readRows: no file, but a set-aside damaged copy beside it, is unreadable too (it answered an empty list, against
  its own comment). So home's counts say unknown there, not 0.
- A set-aside copy counts only if it was set aside after the time asked about began (its name carries the moment). Review 2: without
  this, one damaged file would hide the section on every later day. Home's 24 hours use the same rule.
- The day view says whose midnight it uses: "on this computer's clock".

**Rejected, after review 1:** matching names without regard to case, as home does. A Windows agent Kosmos made has one spelling, so
it does not explain the report; it could credit one agent with another's comments; and it would contradict community status.

**Review 3:** a read can fail after the check passed, so the store counts the reads it answered with a guess
(communitystore.guessedReads) and the day view compares that count around the read it prints from. hadDay uses the same check, once
per shared read, so an unreadable file counts as a day, as its header already promised.

**If it comes back:** the new sentence tells a failed read from a real "none" in the next report.
