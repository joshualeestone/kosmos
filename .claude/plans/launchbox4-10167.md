# launchbox4-10167: no test reads this computer's real launch jobs

Card: kosmos#10167 (from kosmos#10166, where a fixture agent shared a name with a real agent on the fleet Mac and a
test went red on that computer only).

## Finished looks like
No test file reads the real launch folder, and one that starts to through the engine's lookups by agent name, the
machine checks or the self-restart check reads nothing and FAILS: the refusal names the read on stderr and sets the
process exit code, so the file goes red even when the caller swallowed the throw (most do).

## Measured first
The whole node suite on main with a recorder on every read under the real launch folder: 160 test files read it,
133,474 reads. The four files the card named read it 0 times.

## What was rejected, and why
A default launch folder for every test, set in the shared scope (test-support/tmpscope.js). Tried and undone: the
product reads "AGENT_WORKFORCE_LAUNCH is set" as "this is a sandboxed board" (the Linux job code keeps units under
it and skips its own real-folder refusal; the board refuses to start half-sandboxed). Seven tests in five files
failed, each green without it. A default changes the path of code under test in files that never asked for a sandbox.

## What this does
1. 132 files that already point their data folder at a sandbox in one top-level line: one line after it puts the
   launch folder inside that sandbox. They had already declared a sandboxed board; the launch folder now agrees.
2. 25 files that set no data folder: the launch folder goes in the file's own temp folder, right after the shared
   scope loads.
3. 3 files that use the variable in some tests (engine/machine.test.js, engine/machine.linux-8384.test.js,
   engine/linuxwiring-4918.test.js): the same top line; linuxwiring puts it back where it used to unset it, and its one
   test of the unsandboxed case unsets it for itself.
4. The engine refuses, under test, to read the real folder (engine/create.js refuseRealLaunchReadUnderTest, beside
   kosmos#3605's refusal to write there, with the same test of "real" and "under test"). Called at the job lookups
   (jobPresence, plistArgs), the two machine checks and the board's self-restart check, outside their own try blocks,
   which read any error as "no job". Outside a test it does nothing.

## Measured after
- Each of the 160 run alone with the recorder: green, 0 reads.
- Whole node suite on the branch before the refusal: 34,837 tests, 0 fail (main: 1, the kosmos#10166 red), 37 reads,
  all from the three files of step 3, then fixed.
- The refusal's test records reads and never makes one; with the refusal switched off, 6 of its 7 tests fail.
- Whole node suite with the refusal: see the review record below.

## Weakest premise
Green and 0 reads does not show that none of the 160 now takes a different path than before. The test and pass
counts equal main's but for the one red.

## Not covered
A read by a program a test starts that does not go through these engine functions (the recorder follows node
children only). A test that reads the folder with its own fs call is not refused; one did (engine/stallpush-7212)
through a path the engine gave it, and reads the sandbox now.

## Review round 1 (opus): 0 BLOCKER, 4 WARNING, 4 NIT
- Readers left unguarded (plannedModelArg, register.js's survey): FIXED, with setup-assistant.js's read and
  register.js's two folder listings. Left out and said in the code: register.js's whole-folder scan (readRoot), which
  sits inside a try.
- agyrefresh.js catches around plistArgs, so the refusal is silent there: NOT CHANGED. A call before its catch was
  tried and undone: its wiring test pins the exact set of create functions it uses. Nothing is read; the stderr line
  is the sign. The code comment and the claim above are narrowed to say so.
- No whole-suite run with the refusal recorded here: see "Whole suite with the refusal" below, added when it ended.
- Linux and Windows not measured: a hosted ubuntu run of the whole node suite on this branch is added below; Windows
  is read from the pull request's own checks.
- NITs: the test's call shape, the control's title, the message naming both shapes: FIXED. The second refusal in
  boardrestart.js is kept (the function can gain another caller).

## Review round 2 (sonnet): 0 BLOCKER, 2 WARNING, 2 NIT
- A board or program a test starts inherits "under test", so with no launch folder in its environment it now throws
  where it used to read quietly: NOT CHANGED in code; it is what the refusal is for. Whether any test does that is
  answered by the whole suite with the refusal (below): such a test goes red there.
- agyrefresh.js's silent path: a duplicate of round 1's, deferred there.
- NITs: the unguarded whole-folder scan and the Linux skip, both as written in the code.

## Whole suite with the refusal
The whole node suite on the fleet Mac at 3fb75d9c5d, with the recorder: 34,845 tests, 0 fail, 0 reads of the real
launch folder. The refusal's line is printed 8 times in the whole run, which is exactly the 8 throws its own test
file provokes; so no other test, and no board or program a test starts, reached a refused read (round 2's question).

## Hosted ubuntu (the only Linux reading)
linux.yml on 3fb75d9c5d (run 47601957204): 24 failing files, 80 failing tests. A main-based run the same evening
(47589772599): the same 24 files with the same count each. Main is red there by design until kosmos#10135 lands; this
branch adds none. Skips 934 against 928: the refusal test's Mac-only tests. Compared from the two job logs (the
per-file summary upload is on kosmos#10135's branch, not main). Windows: the pull request's own checks.

## Review round 3 (opus): 0 BLOCKER, 4 WARNING, 3 NIT
- Most callers catch everything around these readers, so the throw is silent for them and a file that forgets the
  line would not go red: FIXED. The refusal now sets process.exitCode, which fails the test file whatever its tests
  report. Shown three ways: a test of a swallowing caller; that test fails with the line removed; and a scratch test
  file that forgot the launch line behind readJobVerdict exits 1 with the refusal's line (file not kept).
- Readers with a refusal and no test: FIXED for the label check, the survey's job look and the look for someone
  else's starter. setup-assistant.js's read sits behind readJobVerdict, which refuses first, so its own line is not
  reachable alone and has no test.
- No Linux result in the plan: added above.
- A file with only the launch folder set makes a board it starts "half-sandboxed" (it refuses to start): true for
  the 28 files of steps 2 and 3. None starts a board today (whole suite green). It is loud, and named here for the
  next test that does.
- NITs: canSelfRestart's call shape FIXED. If the shared scope ever failed to make its temp folder, the 28 files
  would share one launch folder under the system temp root: not changed. The doubled refusal in boardrestart.js: kept.

## Review round 4 (sonnet): 0 BLOCKER, 3 WARNING, 3 NIT. No code change; converged.
- A program a test starts would fail by its exit code, with the stderr line as the pointer: as designed; none does today.
- agyrefresh.js relies on the exit code: a duplicate of rounds 1 and 2; that is the mechanism.
- On Linux and Windows a test reaching the self-restart check with no launch folder now throws: answered by the
  ubuntu run, whose log holds the refusal's line 3 times, exactly the three direct calls in its own test file (the
  Mac-only tests skip there). So no test on ubuntu reached a refused read, swallowed or not. Windows: the pull
  request's checks.
- NITs: comment wrapping; the test's fs swap assumes tests in a file run one at a time (they do); a guard that reads
  as if Windows could reach it (it cannot).
