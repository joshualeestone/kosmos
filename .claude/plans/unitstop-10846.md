# unitstop-10846: the Linux uninstall stops and removes this install's agent units

Card: kosmos#10846. On Linux, uninstalling Kosmos left each agent's systemd user unit (kosmos-agent-<name>.service,
Restart=always, enabled at login) in place, restarting every 10 seconds against a supervisor the uninstall deleted.

## Change
- install/setup.sh: `_kosmos_linux_remove_agent_units`, called from the uninstall right after the plist loop, Linux
  only, with this install's supervisor path.
  - Units folder: linuxjob.defaultSystemdDir's order (AGENT_WORKFORCE_SYSTEMD_DIR, a sandbox's
    AGENT_WORKFORCE_LAUNCH/systemd/user, ~/.config/systemd/user).
  - Ownership: the unit's quoted `"/bin/bash" "<supervisor>"` pair (on its ExecStart line); any other unit is left
    and named.
  - systemctl only when linuxjob's would (sandboxedWithoutSystemdFor), each stop capped at 30 s where coreutils'
    timeout exists.
  - A stop that failed for any reason but systemd not having the unit (linuxjob's notLoaded rule, word for word)
    keeps the file and says how to stop it.
  - Every unit of this install sets _agents_stopped, as the plist loop does.
- engine/linuxjob.uninstall-10846.test.js: runs the real function lifted from setup.sh (under set -eu and pipefail)
  against a temp units folder and a stub systemctl; units are written by linuxjob.unitFor.

## Not done here
- The Mac side is #10841 (Raiden), in the same part of the uninstall; a trial merge with its branch is clean.
- A supervisor path that linuxjob's unitSafe would escape cannot match, so such a unit is left and named (safe side).
