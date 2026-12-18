# linuxsweep-11447: the Linux uninstall stops the agents' tmux sessions too

Card: kosmos#11447 (filed 12-17 by Ice Cream Kitty while proving #10846 on a real Linux user manager).

## What a person saw
On Linux, `setup.sh --uninstall` removes every agent's systemd unit (#10846) but says "running agents are not stopped
on Linux yet; end their tmux sessions by hand if they still run", and each agent's tmux session and runner keep running
after Kosmos is gone. Measured on a GitHub ubuntu-24.04 runner with the served 0.8.64 installer (kosmos-relay probe run
50203315103).

## Why it was so
The #10841 session sweep skipped Linux on purpose: a stopped session would come back in 10 seconds from its unit's
Restart=always. #10846 now disables and removes those units (`_kosmos_linux_remove_agent_units`) before the sweep, so
the reason is gone.

## What changes
- install/setup.sh, the #10841 kill gate: the `uname != Darwin` arm that refused on Linux is removed. The default-install
  check reads the account's real home with `dscl` on macOS and `getent passwd <uid>` (sixth field) elsewhere. No answer
  still means nothing is stopped. Every other guard is unchanged: no sandbox variable, KOSMOS_HOME is the default
  folder, the `@kosmos_agent` mark, `=name` targets, this run's own session last.
- install.uninstall-stopagents-10841.test.js: the sandbox test expects the one sandbox line on both platforms; the
  source pin now asserts there is no Linux refusal, the per-platform home read, and that the unit removal comes before
  the session sweep.
- tools.node-platform-10135.test.js: the 10841 test no longer asks which platform it is on, so it leaves that list.

## Tests
- install.uninstall-stopagents-10841.test.js 23 of 23; with the Linux refusal put back the source pin fails ("the
  Linux-only refusal is back").
- install.uninstall-sweep.test.js, install.sharedicon-5913.test.js, tools.node-platform-10135.test.js pass.
- Real Linux: the same probe (served install, an agent unit started by the app's own linuxjob on Kosmos's tmux), then
  this branch's --uninstall: the agent session and runner are gone; an unmarked `notes` session on the same server
  stays.

## Weakest premise
That every unit was actually removed before the sweep. A unit whose `disable --now` failed is kept (and named), and
its session, once stopped, comes back in 10 seconds. The uninstall then says it stopped that agent. It is no worse
than today (nothing stopped), and the kept unit is already reported; if that case shows up, the sweep could skip the
sessions of kept units.
