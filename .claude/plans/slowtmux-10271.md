# slowtmux-10271: the slow-tmux round judged by order, not a clock

**Finished looks like:** `server.sweeproster-unheld-9486.test.js` "a round through a slow tmux" decides whether the board's thread was held from what happened, never from how long a pause was, stays green on a heavily loaded machine, and still goes red when a tmux call holds the thread.

**Why:** it went red on PR #10186 (run 47680310591, suite node 3/3) with a 1856 ms gap against a 1000 ms bound, on a runner at load 6. That PR touches only Windows files; the file passed 3 of 3 alone on the same head.

**Change:** each fake tmux call writes started-<id>, sleeps, writes free-<id> only if seen-<id> appeared meanwhile, then done-<id>. The test's setImmediate spin writes seen-<id> for every started-<id>. The case requires a finished list-panes call and every done call to be free. The CONTROL case runs the blocking read with the same spin and requires no free marks.

**Rejected:** raising the bound (moves the coin flip; a held list-panes is 2000 ms and a busy pause reached 1856 ms); keeping a loose clock bound beside the handshake (any bound that catches a sub-second hold is the one that flaked).

**Proven:** green 3 of 3 alone; green 3 of 3 at load 21; red when a blocking read is put inside the round (perturbed, restored); the control shows the marks read held across the blocking read; full pre-pr passed.

**Not covered, decided:** a hold outside every tmux call, or over only part of one.

**Weakest premise:** that a free thread gets one turn inside a 1 s sleep on any runner. A machine starved for most of a second would still fail it, but far more rarely than a 1000 ms gap bound.
