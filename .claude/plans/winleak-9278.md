# kosmos#9278 step 3 (branch winleak-9278): the leftover-process checks and stops on Windows

Steps 1 and 2 (Angel, PRs #9304 and #9332) made npm test on Windows keep its temp files in the run root and stop a
stuck test file. What is still Windows-less, and what run-tests.sh says at start does not run there:

- #4273 `leak_process_check` (tools/lib/test-leak-guard.sh): after a suite that finished, an orphaned process whose
  command line names the run root is stopped and the run goes red.
- #8890 `leak_process_stop_root`: at the end of any run (the exit trap, so also a stopped run), stop this run's own
  processes that name the root.
- #9159 `rt_stop_own_node` (tools/run-tests.sh): on exit, stop this run's own `node --test` and its tree.

All three read `ps -A`, which Git Bash's ps refuses, so on Windows they see nothing.

## Approach

One Windows process snapshot, the one the step 2 watchdog already uses (`rt_wd_snap_win`: Get-CimInstance, pid,
parent pid, age, start ticks, command line), and stops by `taskkill //F` on the Windows pid. Decisions that need a
measurement on the Windows runner first (never-merge branch winleak-9278-never-merge, tools/winleak-9278-probe.sh):

1. How a native process's command line spells the run root (Windows form, 8.3 short name, forward slashes), so the
   root matcher can know every spelling.
2. What "orphaned" means: Windows has no parent pid 1. An orphan keeps the dead parent's pid, which can be reused, so
   the candidate test is "the parent pid is not in the snapshot, or its process started after the child".
3. Whether a native child's parent pid is the Git Bash shell's Windows pid (/proc/$$/winpid), for "this run's own".
4. Whether taskkill stops each shape, and what it returns.

## Measurements


Measured on GitHub's Windows runner (never-merge branch winleak-9278-never-merge, run 46196896505, tools/winleak-9278-probe.sh), a run root `/tmp/kt484` and three node stubs left running in it:

1. **A native command line spells the root several ways.** Started from Git Bash with `"$ROOT/stub.js"`: `C:/Users/RUNNER~1/AppData/Local/Temp/kt484/stub.js` (forward slashes, 8.3 short name). Started by node with `path.join(__dirname, ...)`: `C:\Users\RUNNER~1\AppData\Local\Temp\kt484\stub.js`. The long name (`runneradmin`) is what `pwd -P` and `cygpath -l` give. So the Windows matcher takes the msys, `cygpath -m` and `cygpath -w` forms, short and long, case-blind, with `\` as a boundary too.
2. **The Windows parent pid cannot say "orphaned".** A process Git Bash started has a `bash.exe` as its Windows parent that lives as long as it does: both the orphan (its subshell had exited) and a live child of the shell showed a live `bash.exe` parent (1648 and 7736; the shell itself was 1420).
3. **(Superseded by review 1 and run 46199286902: an msys parent of 1 does NOT mean orphaned; see Design, as built.)** **Git Bash's own `/proc` does say it, with the Mac's rule:** the orphan was `msys 497, winpid 4916, ppid 1`. A process node spawned natively (`detached: true`) is not in `/proc`; its Windows parent is simply gone from the snapshot (`8892`: parent `892` not in it). A non-detached grandchild ended with its spawner and needs no stop.
4. **`taskkill //F //PID` stopped each of the three** (rc 0, about 60 ms, then gone from tasklist); a pid that does not exist gives rc 128. The snapshot took 2.45 s for 155 processes.

**Design, as built** (it changed after review 1; see below):
- One Windows snapshot (`leak_win_snap`, the same query as the step 2 watchdog's `rt_wd_snap_win`, held equal by a
  test) joined with Git Bash's `/proc` (msys pid, msys parent, Windows pid), in a pure `leak_win_join`.
- **Orphaned (#4273).** Review 1 found that an msys parent of 1 does NOT mean orphaned: it means the parent is not a
  Git Bash process, so a Git Bash process another live program started (another agent's shell, a terminal) has it
  too, as does this run's own shell. Measured on the runner (run 46199286902): a Git Bash process that runs a program
  keeps a bash "stub" as its Windows parent, not in `/proc`, and the stub's own parent is gone for an orphan and alive
  for a process something owns. So the join walks up the Windows parents, passing through a stub (a bash not in
  `/proc`, directly above a process that is: review 3, so another installation's shell is an owner); a parent that
  is gone, or started after its child (a reused pid), means orphaned; any other live parent means owned.
- **This run's own (#8890, #9159):** descendants of `$$` in `/proc`, or Windows descendants of those (with the same
  reused-pid rule).
- **Stops** are `taskkill //F` per Windows pid, no TERM grace. The end-of-run stop and the leak check act only on what
  a second snapshot still shows with the same pid and start ticks; the own-node stop re-reads `/proc` before each
  runner and stops each process of the tree it built, not `taskkill //T` (review 2). An empty snapshot is said.
- The Mac code is not changed: each Mac function hands over to its Windows twin first.

**Weakest premises:** that the 8.3 short and long spellings are all the forms a test's child can carry (a child given
the root through an environment variable only is not seen, as on the Mac); and that every Git Bash stub is a bash
directly above a `/proc` process, which holds for each shape measured (an orphan from a subshell, a live child, a bash
started by a native program, live and exited) but not for an sh.exe stub, which reads as an owner (a missed leak,
never a wrong stop).
