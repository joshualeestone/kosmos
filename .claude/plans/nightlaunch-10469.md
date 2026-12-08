# nightlaunch-10469 (kosmos#10469)

Finished means: the four test files the nightly plain arm named red (AGENT_WORKFORCE_HOME unset) pass there with no kosmos#10167 refusal, still pass with a cut home, and the next scheduled plain night is green or names new checks.

Cause: each read the real ~/Library/LaunchAgents when no cut home steers it, and the #10167 guard refused the read and failed the file. Fix: each sets AGENT_WORKFORCE_LAUNCH inside its own sandbox, as the guard's message says.
