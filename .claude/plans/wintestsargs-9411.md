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
- The test never starts the list itself: its one child run (--help) carries an invalid WINDOWS_TESTS_SHARD, so if
  main() stopped asking refusal() the run would stop at the shard check before selecting a file. (My first version set
  WINDOWS_TESTS_HERE=1 there; its mutant ran the real list for 30 s before the timeout killed it, no orphans left.)
- Weakest premise: nothing else runs windows-tests.js as a program. Measured by grep: only the Windows CI job runs
  it; tools.windows-tests-schtasks-7247 and run-tests.sh load it as a module.

## Test
tools.windows-tests-args-9411.test.js: an argument refused on darwin, linux and win32 (even with the opt-in); no
argument off Windows refused unless "1"; the CI form not refused (control); main() wired (--help as a child exits 2
with the usage and selects nothing). The unwired-main mutant fails that last arm safely (exit 1 at the shard check).
engine/windows-tests-1777, tools.windows-tests-schtasks-7247, the run-tests win tests and tools.every-test-runs pass.
