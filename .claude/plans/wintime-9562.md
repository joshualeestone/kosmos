# wintime-9562: the Windows shards split by time, not by name (kosmos#9562)

**Done means:** the four Windows shard jobs take about the same time, so the required `windows` check finishes when the
work is done rather than when the unluckiest shard is; every selected file still runs exactly once; a file new to the
time table still runs and is named.

**Measured first (read-only, on #9562):** eight green runs on 2026-11-30, every shard log. Every shard runs 219 or 220
files; one takes 19 to 28 file-minutes, the others 7 to 13. All four start within 3 s of the run, so the run ends with
the heavy one. The name split keeps engine/win32apply (342 s) and engine/remote (304 s) in one shard every run.

**Decided:** a committed table of median seconds per file (tools/windows-test-times.json, rebuilt by
tools/windows-test-times.js from shard logs). shardFiles places the longest first into the lightest shard (fewest
files on a tie, then the lowest shard), by position. A file not in the table runs at the table's mean time after the
known ones, and main() names it.

**Rejected:** pinning the two slow files to fixed shards (the next slow file restacks it again); a runtime measurement
shared between jobs (the four jobs start together and cannot see each other).

**Weakest premise:** that runner times are stable enough between runs for a fixed table to keep its gain. A held-out
replay (split from the older five runs, played on the newest three) saved 11.8 to 13.0 minutes, so it holds at
tonight's spread. What would change it: shards drifting apart again on PRs, which the first runs after merge will show.

**Splinter's two limits (23:12):** a file not in the table runs, on the lightest shard, named; every file runs exactly
once, pinned by a test. Both hold, with controls.

**Not here:** the two that busy-wait on purpose (engine/remote, tools.run-tests-winwd-9278), a separate change.
