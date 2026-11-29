# kosmos#9411: windows-tests.js refuses an argument, and refuses its whole list off Windows unless asked

## What
`node tools/windows-tests.js --help` on a Mac started the whole Windows file list (854 files) outside the machine
queue, beside other agents' validations (Angel and Mona Lisa, 11-29): main() read no arguments.

## Change
- `refusal(argv, env, platform)` (pure, exported with USAGE): any argument -> exit 2 with the usage (nothing run); off
  win32 with no argument -> exit 2 unless WINDOWS_TESTS_HERE=1, naming the queued form
  (`WINDOWS_TESTS_HERE=1 tools/queued-heavy.sh "windows-tests" node tools/windows-tests.js`). main() asks it first.
- The Windows CI job (`node tools/windows-tests.js`, no argument, on win32) is unchanged.

## Decisions
- Exit 2 for --help too (the card's proposal): it is a refusal to run, and a caller scripting it sees non-zero.
- Only "1" opts in. The opt-in never lets an argument through.
- The test never starts the list itself: each of its three child runs carries an invalid WINDOWS_TESTS_SHARD, so a
  run that is not refused stops at the shard check before selecting a file. (My first version set
  WINDOWS_TESTS_HERE=1 there; its mutant ran the real list for 30 s before the timeout killed it, no orphans left.)
- Weakest premise: nothing else runs windows-tests.js as a program. Measured by grep: only the Windows CI job runs
  it; tools.windows-tests-schtasks-7247, run-tests.sh, engine/windows-tests-1777, test-support/hostimports-8368 and
  server.trust-restart-fallback-2129 load it as a module (require.main keeps main() from running there).

## Test
tools.windows-tests-args-9411.test.js: an argument refused on darwin, linux and win32 (even with the opt-in); no
argument off Windows refused unless "1"; the CI form not refused (control); three child runs hold how main() asks it:
--help exits 2 with the usage; no argument off Windows exits 2 naming the queue (the platform); with the opt-in, no
argument reaches the shard check on every platform (the env). The unwired-main mutant fails the first two child arms, and each of its runs ends safely at the shard check
(exit 1); the platform mutant fails the no-argument arm, the empty-env one the opt-in arm, an argv-[] one the --help arm.
engine/windows-tests-1777, tools.windows-tests-schtasks-7247, the run-tests win tests and tools.every-test-runs pass.

## Review round 1
- SHOULD-FIX taken: the only child run (--help) is refused on every platform, so a main() passing refusal() a fixed
  'win32' or an empty env passed (measured). A second child (no argument, invalid shard, no opt-in) now must exit 2
  naming the queue off Windows (exit 1 at the shard check on win32), so the platform wiring is held (round 2: an empty env was still refused there, so a third child with the opt-in now
  holds the env).
- NITs taken: the header comment states the new rules; the plan lists every module that loads the script. (854 was
  the count when it happened; it selects 856 now, this file included.)

## Review round 2
- SHOULD-FIX taken: the env wiring was not held (an empty-env main() passed). A third child (opt-in, no argument,
  invalid shard) must reach the shard check on every platform; the empty-env mutant is refused and fails it.
- SHOULD-FIX taken: the test header and plan said one child run; they now say three, and why each is safe.
- NIT taken: the header's new lines no longer split a sentence.

## Review round 3
- SHOULD-FIX taken: the plan said the unwired-main mutant fails the last arm; it fails the first two (the reviewer ran
  all four wiring mutants, each caught by its own arm).
- NIT taken: the 20 s timing assertion is gone (a flake risk on a loaded box; the exit code and usage hold the claim).
- NIT left: the refusal prints to stdout, as the script's other output does.
