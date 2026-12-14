# remindwin-11037: server.remind-11037 test red on the Windows runner

Angel found it (m15011): windows-rest run 49237543889, shard 7, red twice. The "deleting a leftover for good" test gets
`ok:false, "we could not check whether anything still starts Stray at login"`.

Cause: on Windows, engine/delete-leftover.js asks win32job.presence (a `schtasks /Query`) before offering a delete, and a
test process never reaches the real Task Scheduler (win32job.run refuses it), so the look reads `known:false` and the
delete is refused by design.

Fix (test only): the test stubs win32job's runner with schtasks' answer for a task that does not exist, and restores it
in `finally`. Off Windows the delete never makes that query. Not Angel's childArgs() fix: this test loads the server in
process, it starts no board child, and tmux is not what failed.

Proof: the PR's windows-rest job runs this file (auto-selected). macOS: 7 of 7 pass.
