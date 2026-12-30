# procread-12007: the Windows watchdog's /proc reads stay quiet for an exited process

Card: kosmos#12007. Red on main: run 52747936580, windows shard 3, tools.run-tests-only-4929.test.js:173 "a lib did not
load", whose output held `tools/run-tests.sh: line 503: /proc/148/ppid: No such file or directory`.

## Call
Wrap the three /proc reads in rt_wd_loop_win (ppid, cmdline, winpid) in `{ ...; } 2>/dev/null`. Behaviour is unchanged:
a missing file already meant "not ours"; only the message is gone.

## Rejected
- Loosening the 4929 test's "No such file" match: it would also stop catching a real missing lib.
- Testing the file exists first: still a race between the test and the read.
- Moving 2>/dev/null before the < (as rt_stop_own_node_win already does at its /proc reads, so that function is not a
  source of the message): equally correct, inside $(...) too (run-tests.sh writes its cmdline read that way); braces are a style choice. The
  test accepts both.

## Weakest premise
That this is the only source of "No such file" in that test's Windows output; it is the one in this run. Overlap with
Mona Lisa's #11989 checked: that PR changes only engine/shippedcreds-11964.test.js.

## Tests
- New tools.windows-watchdog-procread-12007.test.js: every /proc read in the loop is brace-wrapped or has 2>/dev/null before the < (reads the source; runs on
  every platform), and a bash CONTROL showing the trailing form leaks and the braced form does not. The tools.windows- name
  selects the file for the Windows PR job, so both run in Git Bash there.
- Mutation: one read reverted to the old form turns the first test red (1 pass, 1 fail).
- The loop itself runs only on Windows; CI's Windows jobs exercise it.

## Review log
- Round 1 (opus): CONVENTION, FIXED: the control used /bin/bash and was skipped on Windows; now a bare bash (Git Bash
  there), no skip. NITs taken: the source check accepts 2>/dev/null before the <, counts every read on a line; the plan
  names the sibling form.
- Round 2 (sonnet): WARNING x2, FIXED: the "runs on the Windows job" claim was false (the file was not selected) and the
  plan still said "skipped on Windows". Renamed to tools.windows-watchdog-procread-12007.test.js, which windows-tests.js
  selects by name. NIT taken: the check finds any read from a "$d"/"${d}" or /proc/ path, not only "$d/[a-z]+".
- Round 3 (opus): CLEAN at B/W/C. NITs taken: the plan's reason for braces was false (the other order covers $(...)
  too); the Tests line names both forms. Not taken: an unquoted fourth read is unseen by the count (the repo quotes its
  paths); the safe pattern fails closed on some correct shapes (errs safe).
