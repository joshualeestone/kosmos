# winrest2-9689: the nightly Windows run, one more red file (kosmos#9689)

**Finished looks like:** the nightly Windows run of the unselected test files no longer goes red on
engine/status.replied-since-9965.test.js, and the Mac and Linux runs of that file are unchanged.

## What was red
Nightly run 47507857017 on main 11fc6d6485: four tests in that file. They spawn /bin/sh, write a shell-script
stand-in for tmux, and the code under test reads the pane's process with `ps eww` and `pgrep -P`.

## The call
Skip those four on Windows with skipOnWin32 and a plain mechanism reason. Not a product bug: server.js
(freshAndEmpty) returns on win32 before paneSessionReadAsync is called, by design (Windows has no tmux pane).

- Rejected: a Windows arm of the tests. There is no Windows read to test.
- Rejected: the helper's "what it checks exists on Windows" wording naming kosmos#9965. My first version said this
  and review 1 showed it false.
- Weakest premise: the file now joins the per-pull-request Windows job (it uses the helper). Its other six tests
  passed on Windows in the nightly; the per-pull-request job on this branch is the first run that shows it there.
- Would change my mind: an account move on Windows that is meant to skip an unanswered session.

## Review record
Two blind rounds, one reviewer at a time; round 2 read the whole branch. See the proof file.
