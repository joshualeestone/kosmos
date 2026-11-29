# pidwait-9406: wait for the fake gh's pid, not for its pid file (kosmos#9406)

## Finished looks like
The two #6266 process-group tests in tools.site-deploy-kick-6266.test.js can no longer read the fake gh's pid file in
the moment between its creation and its pid being written, and a control shows the old wait would have.

## Cause (measured in the fixture, not only reasoned)
The fake writes `echo $$ > "$FAKE_PIDFILE"`: the shell creates the file empty, then writes the pid. The tests waited
for `fs.existsSync(pf)` and read at once, so under load they could read '' (Number('') is 0) and fail their
PRECONDITION, as seen once on 11-29 (load 3.26).

## Change (test file only)
- pidIn(file): the pid a file holds, or 0. waitForPids(files): waits until every file holds a pid, within the same
  50 x 100 ms bound, and returns them.
- "a hard kill ... takes gh with it" and "a TERM to the perl wrapper alone ..." use it.
- Control: a file created empty with its pid written 300 ms later: the old read sees no pid, the new wait gets it; a
  file that never comes gives 0, not a throw. Mutation: making the helper wait for existence turns the control red.

- Review 1: pidIn accepts only a whole line (`echo` ends the pid with a newline), so a read part way through a write
  cannot give a wrong pid that the cleanup would then kill.
- Review 1: the file leaves tools/windows-tests.js ALL_SKIP_OK, whose entry said every arm skips on Windows: the new
  control runs there (fs and timers only), so the entry would read stale and block the Windows job.

## Rejected
- Making the fake write atomically (temp file, then rename): also closes it, but the wait is where the assumption
  lives, and the control then exercises the real helper rather than a fixture that can no longer show the race.

## Weakest premise
That this was the cause of the one failure seen. The failure was the assertion, not an ENOENT, which only the
empty-file window explains; but it was seen once.
