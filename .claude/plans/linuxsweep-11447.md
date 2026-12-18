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
- install/setup.sh, `_kosmos_linux_remove_agent_units` (review 1): a unit it leaves (another install's, or one whose
  `disable --now` failed) puts its session on `_kt_other`, as the macOS plist loop does for another install's job, so
  the sweep does not stop a session its unit would start again in 10 seconds. The session name is read back from the
  unit name by `_kosmos_unit_session_name` (review 2): linuxjob writes non-[A-Za-z0-9:_.-] bytes as \xNN, and dash
  (/bin/sh on Debian and Ubuntu) cannot read \x with printf %b, so each becomes its byte through an octal escape.
- install.uninstall-stopagents-10841.test.js: the sandbox test expects the one sandbox line on both platforms; the
  source pin now asserts there is no Linux refusal, the per-platform home read, and that the unit removal comes before
  the session sweep; both "leave it" branches put the session on `_kt_other`; and the decode is EXECUTED under /bin/sh
  and dash on names linuxjob's own unitName writes (world-prefixed, %, backslash, space, non-ASCII).
- tools.node-platform-10135.test.js: the 10841 test no longer asks which platform it is on, so it leaves that list.

## Tests
- install.uninstall-stopagents-10841.test.js 23 of 23; with the Linux refusal put back the source pin fails ("the
  Linux-only refusal is back").
- install.uninstall-sweep.test.js, install.sharedicon-5913.test.js, tools.node-platform-10135.test.js pass.
- Real Linux (kosmos-relay probe runs 50203948992 and 50204439482, ubuntu-24.04, served 0.8.64 install, this branch's
  uninstall): our agent's session and runner are gone, "stopped 1 running agent"; an unmarked `notes` session stays;
  a second install's agent (its unit runs another supervisor) is left: "leaving the background service for
  probeother", its unit still enabled and active, its session still there.
- Earlier wording of the same check: the same probe (served install, an agent unit started by the app's own linuxjob on Kosmos's tmux), then
  this branch's --uninstall: the agent session and runner are gone; an unmarked `notes` session on the same server
  stays.

## Weakest premise
That a unit's decoded name is its tmux session's name. tmux turns `.` and `:` in a session name into `_`, and
escapeUnitNamePart leaves both as written, so such a name would not match. Agent names cannot hold either: NAME_RE
(engine/create.js) allows [a-z0-9_-], world ids [A-Za-z0-9_-], and the world separator is `+`, which linuxjob escapes and this decodes. If a
later change widens the names, this match must map them the way tmux does.

## Running the uninstall from inside an agent's own session (Linux)
Not a new risk of this branch: the unit step (#10846) already ran before it. Each agent unit has KillMode=process
(engine/linuxjob.js), so `disable --now` stops only the supervisor; the tmux server, and every shell in its sessions,
survives the unit's stop (systemd logs "Unit process (tmux: server) remains running after unit stopped", seen in the
#11447 probe runs). The sweep then stops this run's own session last, as on a Mac.
