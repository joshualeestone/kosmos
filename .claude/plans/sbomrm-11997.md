# sbomrm-11997: sbom-o05's temp-folder cleanups go through removeTree

Card: kosmos#11997. Red on main: run 52747936569, suite (node 2/3), test at tools.sbom-o05.test.js:858 (review 28):
both assertions passed; the finally's `fs.rmSync(root, { recursive: true, force: true })` threw ENOTEMPTY.

## Call
All seven recursive cleanups in tools.sbom-o05.test.js use `removeTree` (test-support/remove-tree.js): retries
EPERM/EBUSY/ENOTEMPTY/EACCES with pauses (about 7 s), says on stderr when it needed more than one try, and throws
naming the folder after that.

## Rejected
- `rmSync` with `maxRetries`/`retryDelay` (my first call): it does retry ENOTEMPTY (review 1 measured it), but the
  budget is set per call and stays silent; removeTree is the suite's shared helper with a longer budget than the 5 x 100 ms
  the card proposed, a note on stderr
  when it needed a retry, and an error naming the folder. My first measurement was wrong (see review log).
- Catching and dropping the cleanup error: a real leftover would go unseen.

## Weakest premise
The writer inside the folder is transient (under about 7 s). Not identified which process wrote (git leaves background
work in .git is the likely one, not measured on the CI Mac).

## Tests
tools.sbom-o05.test.js 57/57. A scratch race experiment (a child writing into the folder while it is removed) showed plain
rmSync failing 10/10 and removeTree removing it 10/10; its maxRetries arm was flawed (see review 1).

## Review log
- Round 1 (opus): WARNING, FIXED: my comment, plan and card said rmSync's maxRetries gave up at once on ENOTEMPTY on
  Node 26.8. False: the reviewer measured it retrying (600 ms writer: maxRetries 5x200 removed 6/6; a 1000 ms delay
  waited about 11 s). My "0 ms" case was a read-only folder (the inner error is EACCES, not retried) and my race used a
  3x100 ms budget shorter than the writer. Comment now states removeTree's real reasons; the "30 files may be unsafe"
  note is withdrawn.
- Round 2 (sonnet): WARNING, FIXED: the first commit's message still carried the withdrawn maxRetries claim; the branch
  history was rewritten (same code) so no commit states it. NITs taken: the Tests line now describes the experiment;
  a double blank line removed.
- Round 3 (opus): CLEAN at B/W/C. NITs taken: remove-tree.js's header names #11997 as a non-Windows reason to keep
  ENOTEMPTY retried (so nobody narrows it to win32); the plan's "longer budget" names what it is longer than. Not taken:
  six temp folders in the file have no cleanup at all (on main, outside this diff; tmpscope sweeps them at exit).
- Round 4 (sonnet): CLEAN at B/W/C. NITs taken: test-support.remove-tree.test.js gains an ENOTEMPTY arm (the header's
  "keep it retried" now has a test that fails if it is narrowed or dropped); both comments say the writer is the likely
  cause, not an established one.
