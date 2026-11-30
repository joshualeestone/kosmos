'use strict';
/* kosmos#9262: loaded with --require into a board a test starts as a child process, on Windows only (see
   test-support/jobfixture.js childArgs). It installs jobfixture's stand-in Task Scheduler in that child, so the child
   board reads the task files the test wrote into the shared sandbox (AGENT_WORKFORCE_LAUNCH/win32-tasks), as an
   in-process test's board does. Without it the stand-in lives in the test process only. */
require('./jobfixture').useJobStore();
