# kosmos#10476: privatedir.test.js rewrites a running stand-in CLI (ETXTBSY on Linux)

## The call
`runHook()` in engine/privatedir.test.js wrote its stand-in `kosmos` CLI with writeFileSync at the same path on
every call. The control calls it twice into one folder (PreToolUse, then Stop), and the hook sends its reports in the
background (report(), report_turn_end()), so on Linux the second write can meet a still-running copy: ETXTBSY. Seen on PR #10394,
run 47906368824, suite node linux 2/3. Fix: write a new file and rename it over the path. A rename never opens the
running file, and the hook always sees a whole file.

## Rejected
- Write once per folder (skip when present): also works, but leaves the next reader to work out why the second
  call is safe; the rename is safe for any caller.
- Retry on ETXTBSY: hides the race instead of removing it.

## Weakest premise
That the running copy is the previous runHook's backgrounded report (the PreToolUse call's `report working`), still
executing when the next call writes. Not reproducible
on macOS (it does not refuse the write); the fix rests on Linux's rule that ETXTBSY comes from OPENING a running
file for writing, which rename(2) does not do.

## Guard
The control asserts the stand-in's inode changes between its two runHook calls, so an in-place write fails on
macOS too, where the ETXTBSY race itself cannot happen.
