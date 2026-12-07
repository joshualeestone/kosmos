'use strict';
/**
 * Systemd user units for the Kosmos board on Linux.
 *
 * Keeps the board running after machine restart / crash, mirroring macOS
 * com.kosmos.board.plist and Windows Scheduled Tasks.
 *
 * Callers: engine/boardrestart.js (self-restart on a world switch or a user restart); install/setup.sh on
 * Linux calls installBoard, loadedBoardJob, removeBoard and boardUnitPath (#4920) through the installed node.
 * install/kosmos never loads this file: it names the
 * same unit itself (_kosmos_board_systemd_unit, kept equal by tools/test-board-supervised-linux-4918.sh).
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');


/* The unit folder and the real runner are linuxjob.js's own (one definition each; #4918 review 11). This module keeps
   its own test seams, so a board test can point them elsewhere without touching the agent ones. */
let systemdDirFn = () => require('./linuxjob').defaultSystemdDir();

function systemdDir() {
  return systemdDirFn();
}

let systemdDirOverridden = false;
function setSystemdDirForTests(fn) {
  systemdDirOverridden = typeof fn === 'function';
  systemdDirFn = typeof fn === 'function' ? fn : () => require('./linuxjob').defaultSystemdDir();
}

let runnerFn = (cmd, args) => require('./linuxjob').realRunner(cmd, args);

/* review 22: the same sandbox refusal as linuxjob.runner. A sandboxed board's unit sits where systemd never reads it,
   and systemctl would name the person's REAL kosmos-board unit. */
/* kosmos#8384: the one rule, shared with engine/machine.js's Linux restart row, so the two cannot drift. */
function sandboxedWithoutSystemd() {
  // kosmos#9942: the rule itself lives in linuxjob (sandboxedWithoutSystemdFor), which tools/print-roots.js reads too.
  return require('./linuxjob').sandboxedWithoutSystemdFor(process.env) && !systemdDirOverridden;
}
function runner(cmd, args) {
  if (sandboxedWithoutSystemd()) {
    return { ok: false, code: 1, stdout: '', stderr: '', because: 'a sandboxed board does not manage real systemd units' };
  }
  return runnerFn(cmd, args);
}

function setRunnerForTests(fn) {
  runnerFn = typeof fn === 'function' ? fn : (cmd, args) => require('./linuxjob').realRunner(cmd, args);
}

function defaultKosmosHome() {
  return path.join(os.homedir(), '.local', 'share', 'kosmos');
}

function boardUnitName(kosmosHome) {
  const home = kosmosHome || process.env.KOSMOS_HOME || defaultKosmosHome();
  const normalizedHome = path.resolve(home);
  const normalizedDefault = path.resolve(defaultKosmosHome());
  if (normalizedHome === normalizedDefault) {
    return 'kosmos-board.service';
  }
  const hash = crypto.createHash('sha256').update(normalizedHome).digest('hex').slice(0, 8);
  return `kosmos-board.${hash}.service`;
}

function boardUnitPath(kosmosHome) {
  return path.join(systemdDir(), boardUnitName(kosmosHome));
}

/* kosmos#6667: the pause check's two units, named from the board's (kosmos-board[.<hash>].service ->
   kosmos-pause-check[.<hash>].service and .timer). Not kosmos-board*: setup.sh's uninstall names every other
   kosmos-board*.service as another install's board. setup.sh's _kosmos_linux_pause_check_names derives the same. */
function pauseCheckNames(kosmosHome) {
  const base = boardUnitName(kosmosHome).replace(/^kosmos-board/, 'kosmos-pause-check').replace(/\.service$/, '');
  return { service: base + '.service', timer: base + '.timer' };
}

/* kosmos#6667: systemd's ConditionPathExists=!board.stopped cannot read an update's name files, so an update killed
   while it had the board paused (#6651) left the board down until a person ran kosmos start: the Mac's watchdog
   clears that pause, and Linux had nothing. This oneshot, run every minute by its timer, runs `kosmos board-revive`.
   That command names this board's unit itself (_kosmos_board_systemd_unit, kept equal to boardUnitName), clears ONLY
   a stranded update pause (kosmos_stranded_pause), only while the board's unit is enabled, and then starts the
   board. A person's stop, a live update, or a board down for any other reason is left alone: it is not a keep-alive
   (the board unit's own Restart=on-failure is). */
function pauseCheckUnitsFor(kosmosHome) {
  const home = path.resolve(kosmosHome || process.env.KOSMOS_HOME || defaultKosmosHome());
  const kosmosBin = path.join(home, 'bin', 'kosmos');
  const userHome = os.homedir();
  const { unitSafe } = require('./linuxjob');
  for (const [v, what] of [[home, 'the Kosmos folder'], [userHome, 'the home folder']]) unitSafe(v, what);
  const names = pauseCheckNames(home);
  const service = `[Unit]
Description=Kosmos: start the board again after an update that was killed mid-pause (kosmos#6667)
# A skip, not a failure: with no marker there is nothing to clear (no bash start each minute), and with the Kosmos folder
# gone (deleted by hand, or left by an older release's uninstall) a timer left behind stays quiet instead of failing.
ConditionPathExists=${home}/board.stopped
ConditionPathExists=${kosmosBin}

[Service]
Type=oneshot
ExecStart=/bin/bash "${kosmosBin}" board-revive
WorkingDirectory=${home}
Environment="HOME=${userHome}"
Environment="KOSMOS_HOME=${home}"
Environment="PATH=/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
Environment="LANG=C.UTF-8"
`;
  const timer = `[Unit]
Description=Kosmos: check every minute for an update pause whose update is gone (kosmos#6667)

[Timer]
OnCalendar=minutely
AccuracySec=10s
Unit=${names.service}

[Install]
WantedBy=timers.target
`;
  return { names, service, timer };
}

/* kosmos#8786 S2: the Cloud box's nightly update, named as the pause check is (kosmos-board[.<hash>].service ->
   kosmos-cloud-update[.<hash>].service and .timer), and kept apart from kosmos-board* for the same reason.
   setup.sh's _kosmos_linux_cloud_update_names derives the same. */
function cloudUpdateNames(kosmosHome) {
  const base = boardUnitName(kosmosHome).replace(/^kosmos-board/, 'kosmos-cloud-update').replace(/\.service$/, '');
  return { service: base + '.service', timer: base + '.timer' };
}

/* kosmos#8786 S2: a oneshot that runs `kosmos cloud-update` once a night. Its own unit, outside the board's, so the
   installer's stop of the board cannot kill the run that started it (S1 to S2 interface, point 2). It carries the
   board's port, so the run reads this board's /api/status, and the board unit's PATH and carried values, because the
   update re-runs setup.sh from this unit's environment and setup.sh rewrites the board's unit from it.
   KillMode=process, as the board's: a board the installer starts outside systemd (no enabled unit, or no linger)
   lands in this unit's cgroup, and the default would kill it when the run exits.
   The hour is fixed in UTC on purpose: a Cloud box's own clock says nothing about where its person is. 08:00 UTC is
   the small hours across the Americas; the random two hours stop a fleet of boxes fetching at once. Persistent=false:
   a box that was off then skips the night rather than updating when it comes back, which may be while its person is
   using it. TimeoutStartSec bounds a run that never ends, which would otherwise swallow every later night quietly. */
function cloudUpdateUnitsFor(kosmosHome, port) {
  const home = path.resolve(kosmosHome || process.env.KOSMOS_HOME || defaultKosmosHome());
  const kosmosBin = path.join(home, 'bin', 'kosmos');
  const p = Number(port) || require('./create').boardPort();
  if (!Number.isInteger(p) || p < 1 || p > 65535) throw new Error('the board port is not a port number');
  const userHome = os.homedir();
  const carried = carriedEnv();
  const { unitSafe } = require('./linuxjob');
  for (const [v, what] of [[home, 'the Kosmos folder'], [userHome, 'the home folder'], [carried.sysTmux, 'the tmux path']]) unitSafe(v, what);
  const names = cloudUpdateNames(home);
  const service = `[Unit]
Description=Kosmos: install the newest Kosmos once a night on a Kosmos Cloud computer (kosmos#8786)
# A Kosmos folder deleted by hand leaves a timer that skips quietly instead of failing.
ConditionPathExists=${kosmosBin}

[Service]
Type=oneshot
ExecStart=/bin/bash "${kosmosBin}" cloud-update
WorkingDirectory=${home}
Environment="HOME=${userHome}"
Environment="KOSMOS_HOME=${home}"
Environment="PATH=${unitPathValue(home, carried.sysTmux)}"
Environment="LANG=C.UTF-8"
Environment="KOSMOS_PORT=${p}"
Environment="PORT=${p}"
${carriedEnvLines(carried)}KillMode=process
TimeoutStartSec=3h
`;
  const timer = `[Unit]
Description=Kosmos: once a night, look for a newer Kosmos on this Cloud computer (kosmos#8786)

[Timer]
OnCalendar=*-*-* 08:00:00 UTC
RandomizedDelaySec=2h
Persistent=false
Unit=${names.service}

[Install]
WantedBy=timers.target
`;
  return { names, service, timer };
}

/* Test seam: whether installBoard treats this computer as a Kosmos Cloud box. The board passes nothing. */
let isCloudFn = () => require('./cloudmachine').isCloudMachine();
function setCloudForTests(fn) { isCloudFn = typeof fn === 'function' ? fn : () => require('./cloudmachine').isCloudMachine(); }
/* Whether the latch is positively absent (ENOENT), not merely unreadable: isCloudMachine reads any failure as "not a
   Cloud box", which is right for writing the units and wrong for deleting them, since a state folder that cannot be
   read for a moment would otherwise remove a real Cloud box's nightly update. */
function latchGoneReal() {
  try {
    fs.lstatSync(path.join(require('./remote').stateDir(), require('./cloudmachine').LATCH));
    return false;
  } catch (err) {
    return Boolean(err && err.code === 'ENOENT');
  }
}
let latchGoneFn = latchGoneReal;
function setLatchGoneForTests(fn) { latchGoneFn = typeof fn === 'function' ? fn : latchGoneReal; }

/* The two values an install carries from its own environment into the board's unit (#4918 review 2, #5519), in one
   place: an update re-runs setup.sh from the environment of whatever ran it, and the nightly service (kosmos#8786) must
   hand setup.sh the same values the board's unit would, or the rewritten board unit loses them. */
function carriedEnv() {
  const sysTmux = typeof process.env.AGENT_WORKFORCE_TMUX_BIN === 'string' && path.isAbsolute(process.env.AGENT_WORKFORCE_TMUX_BIN)
    ? process.env.AGENT_WORKFORCE_TMUX_BIN : '';
  const rawBeacon = process.env.AGENT_WORKFORCE_CREATED_URL;
  const beaconUrl = typeof rawBeacon === 'string' && /^https?:\/\/[^\s"'\\%]+$/.test(rawBeacon) ? rawBeacon : '';
  return { sysTmux, beaconUrl, tunnelState: tunnelStateToCarry(process.env.AGENT_WORKFORCE_TUNNEL_STATE) };
}
/* kosmos#9838 slice 2a: a Kosmos Cloud box keeps the tunnel's identity (computer key, TLS key, allowed devices) in a
   folder outside the kosmos user's home, so the home can later be encrypted and the box still reached while it is
   locked. setup.sh exports AGENT_WORKFORCE_TUNNEL_STATE for that folder on a Cloud box whose cloud-init made it; the
   board's unit must carry it too, or the board would look for its identity in the home and start a second one. Carried
   only when it is safe to hand to systemd and to the tunnel: an absolute path of plain characters (no space, quote,
   backslash, % or newline, all of which systemd would read), naming a real directory (not a link) that the installing
   user owns with mode 700. Anything else is left out, and the board then uses its default folder in the home, which is
   today's layout. A Mac or an ordinary Linux install never sets it, so their units are unchanged. */
function tunnelStateToCarry(raw) {
  if (typeof raw !== 'string' || !path.isAbsolute(raw) || !/^\/[A-Za-z0-9._/-]+$/.test(raw)) return '';
  let st;
  try { st = fs.lstatSync(raw); } catch { return ''; }
  if (!st.isDirectory()) return '';
  if (typeof process.getuid === 'function' && st.uid !== process.getuid()) return '';
  if ((st.mode & 0o777) !== 0o700) return '';
  return raw;
}
function carriedEnvLines({ sysTmux, beaconUrl, tunnelState }) {
  return `${sysTmux ? `Environment="AGENT_WORKFORCE_TMUX_BIN=${sysTmux}"\n` : ''}${beaconUrl ? `Environment="AGENT_WORKFORCE_CREATED_URL=${beaconUrl}"\n` : ''}${tunnelState ? `Environment="AGENT_WORKFORCE_TUNNEL_STATE=${tunnelState}"\n` : ''}`;
}
function unitPathValue(home, sysTmux) {
  return `${path.join(home, 'tmux', 'bin')}:${sysTmux ? path.dirname(sysTmux) + ':' : ''}/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin`;
}

function boardUnitFor(kosmosHome, port) {
  const home = path.resolve(kosmosHome || process.env.KOSMOS_HOME || defaultKosmosHome());
  const kosmosBin = path.join(home, 'bin', 'kosmos');
  const p = Number(port) || require('./create').boardPort();   // review 29: create's one derivation of the port
  // An integer only: a string with a newline would add a directive to the unit (review 19).
  if (!Number.isInteger(p) || p < 1 || p > 65535) throw new Error('the board port is not a port number');
  const userHome = os.homedir();
  const stopMarker = path.join(home, 'board.stopped');
  /* #4918 review 2: a Linux install may use the system tmux (no bundled one). The installer's board-run accepts it
     through AGENT_WORKFORCE_TMUX_BIN, so the unit carries that, or a board started by systemd would refuse as
     "incomplete" and restart every 5 seconds. */
  /* #5519 (Josh 10-07: do not count our own Linux installs): an install made with AGENT_WORKFORCE_CREATED_URL set (our
     CI and test runs point it at a dead local address) keeps it in the unit, so the board's install beacon
     (engine/createdbeacon.js) never reaches the live counter, across restarts and updates (an update re-runs setup
     from the board's own environment). Unset, which every real install is, the unit is unchanged. Only a plain
     http(s) URL is carried: no whitespace, quotes, backslash or % (systemd's specifier); anything else is left out
     rather than failing an install. */
  const carried = carriedEnv();
  const { sysTmux } = carried;
  const pathVal = unitPathValue(home, sysTmux);
  const { unitSafe } = require('./linuxjob');
  for (const [v, what] of [[home, 'the Kosmos folder'], [userHome, 'the home folder'], [sysTmux, 'the tmux path']]) unitSafe(v, what);

  return `[Unit]
Description=Kosmos Board
ConditionPathExists=!${stopMarker}

[Service]
ExecStart=/bin/bash "${kosmosBin}" board-run
WorkingDirectory=${home}
Environment="HOME=${userHome}"
Environment="KOSMOS_HOME=${home}"
Environment="PATH=${pathVal}"
Environment="LANG=C.UTF-8"
Environment="KOSMOS_PORT=${p}"
Environment="PORT=${p}"
${carriedEnvLines(carried)}# The board writes where install/kosmos says it does (BOARD_LOG = $KOSMOS_HOME/logs/board.log), as on the Mac,
# never only to the journal: kosmos start sends the person to that file when the board does not come up (review 16).
StandardOutput=append:${path.join(home, 'logs', 'board.log')}
StandardError=append:${path.join(home, 'logs', 'board.log')}
# Stopping the board stops the board only, never a tmux server it may have started (see linuxjob.js).
KillMode=process
# on-failure, not always (#4918, measured on GitHub's ubuntu runner): systemd's automatic restart does not re-check
# ConditionPathExists, and board-run exits 0 when board.stopped is there, so Restart=always restarted a stopped
# board every 5 seconds. A crash or a kill is a failure and is restarted; a clean exit (stopped, or deferring to a
# board already on the port) is not.
Restart=on-failure
# review 28: a SIGTERM exit (kosmos stop) is clean even if node ever reports it as 143, as the agent unit's is.
SuccessExitStatus=143
RestartSec=5

[Install]
WantedBy=default.target
`;
}

/* Writes and enables the board's unit. { ok: false, because } when systemd refused either step. */
function installBoard(kosmosHome, port) {
  const content = boardUnitFor(kosmosHome, port);
  const check = pauseCheckUnitsFor(kosmosHome);
  // systemd's append: needs the folder to exist (review 16).
  try { fs.mkdirSync(path.join(path.resolve(kosmosHome || process.env.KOSMOS_HOME || defaultKosmosHome()), 'logs'), { recursive: true }); } catch { /* the start will say */ }
  const target = boardUnitPath(kosmosHome);
  // #4918 review 3: a test process never writes into the real unit folder (as linuxjob.writeUnitFile).
  if (!systemdDirOverridden && !process.env.AGENT_WORKFORCE_SYSTEMD_DIR && !process.env.AGENT_WORKFORCE_LAUNCH && require('./live-execution').inTestProcess()) {
    throw new Error('a test tried to write the board unit into the real folder (' + target + '); call setSystemdDirForTests first');
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content, 'utf8');
  fs.writeFileSync(path.join(path.dirname(target), check.names.service), check.service, 'utf8');
  fs.writeFileSync(path.join(path.dirname(target), check.names.timer), check.timer, 'utf8');
  /* kosmos#8786 S2: the nightly update, only on a Kosmos Cloud box. Anything that cannot be read is "not one". */
  let cloud = false;
  try { cloud = Boolean(isCloudFn()); } catch { cloud = false; }
  const nightly = cloud ? cloudUpdateUnitsFor(kosmosHome, port) : null;
  if (nightly) {
    fs.writeFileSync(path.join(path.dirname(target), nightly.names.service), nightly.service, 'utf8');
    fs.writeFileSync(path.join(path.dirname(target), nightly.names.timer), nightly.timer, 'utf8');
  } else if ((() => { try { return latchGoneFn(); } catch { return false; } })()) {
    // No longer a Cloud box (the latch is gone): an earlier install's nightly units go, as removeBoard removes them.
    const stale = cloudUpdateNames(kosmosHome);
    if (fs.existsSync(path.join(path.dirname(target), stale.timer))) runner('systemctl', ['--user', 'disable', '--now', stale.timer]);
    for (const f of [stale.timer, stale.service, path.join('timers.target.wants', stale.timer)]) {
      try { const sp = path.join(path.dirname(target), f); if (fs.lstatSync(sp, { throwIfNoEntry: false })) fs.unlinkSync(sp); } catch { /* the next install tries again */ }
    }
  }
  const reload = runner('systemctl', ['--user', 'daemon-reload']);
  if (!reload || !reload.ok) return { ok: false, because: 'systemd did not reload its user units: ' + ((reload && (reload.stderr || reload.because)) || '').trim() };
  const unit = boardUnitName(kosmosHome);
  const en = runner('systemctl', ['--user', 'enable', unit]);
  if (!en || !en.ok) return { ok: false, because: 'systemd did not enable the board: ' + ((en && (en.stderr || en.because)) || '').trim() };
  /* kosmos#6667: the pause check's timer. The board runs without it, so a refusal does not fail the install (the board
     is then as it was before this check existed). It is returned as pauseCheck; setup.sh asks systemd itself instead
     (is-enabled), because its node step's output is matched exactly. */
  const ten = runner('systemctl', ['--user', 'enable', '--now', check.names.timer]);
  const pauseCheck = ten && ten.ok
    ? { ok: true }
    : { ok: false, because: 'systemd did not enable the board\'s pause check (' + check.names.timer + '): ' + ((ten && (ten.stderr || ten.because)) || '').trim() };
  /* kosmos#8786 S2: as the pause check, a refusal does not fail the install: the box is then as it was before this
     timer existed, and says so (cloudUpdate) rather than failing the board. Absent (null) off a Cloud box. */
  let cloudUpdate = null;
  if (nightly) {
    const cen = runner('systemctl', ['--user', 'enable', '--now', nightly.names.timer]);
    cloudUpdate = cen && cen.ok
      ? { ok: true }
      : { ok: false, because: 'systemd did not enable the nightly update (' + nightly.names.timer + '): ' + ((cen && (cen.stderr || cen.because)) || '').trim() };
  }
  /* #4918 review 12: without linger the board stops at logout and does not start at boot, the property this unit
     exists for. Read back, as for agents; the caller (piece D's installer) says so when it is off. */
  let lingering = false;
  const lj = require('./linuxjob');
  try { lingering = lj.runWith((c, a) => runner(c, a), () => lj.enableLinger()).lingering; } catch { lingering = false; }
  return { ok: true, lingering, pauseCheck, cloudUpdate };
}

/* Stops, disables and deletes the board's unit. { ok } is true only when every step held (#4918 review 3), so the
   caller piece D adds can say what did not. A unit systemd does not have counts as stopped. */
function removeBoard(kosmosHome) {
  const unit = boardUnitName(kosmosHome);
  // The one "not loaded" rule, linuxjob's (review 16: it was written twice).
  const failed = (r) => Boolean(r) && !require('./linuxjob').stoppedOrNotLoaded(r);
  const hadFile = fs.existsSync(boardUnitPath(kosmosHome));   // review 29: as linuxjob.remove (review 28)
  /* kosmos#6667: the pause check goes first, so its timer cannot start the board while it is being removed. Its
     refusals are not read: deleting its files is what keeps it from running again, and a delete that fails is said. */
  const check = pauseCheckNames(kosmosHome);
  runner('systemctl', ['--user', 'disable', '--now', check.timer]);
  runner('systemctl', ['--user', 'stop', check.service]);
  /* kosmos#8786 S2: the nightly update too, whether or not this is (still) a Cloud box: a latch removed after the
     install must not leave a timer behind. Only the timer is stopped here: setup.sh's uninstall, this function's one
     caller, stops a nightly run in flight itself first (_kosmos_linux_remove_cloud_update), and knows whether it is
     running inside one. */
  const nightly = cloudUpdateNames(kosmosHome);
  runner('systemctl', ['--user', 'disable', '--now', nightly.timer]);
  try {
    // The timer's enable link too, which a refused disable (no user bus) leaves behind, as setup.sh's helper does.
    for (const f of [check.timer, check.service, path.join('timers.target.wants', check.timer),
      nightly.timer, nightly.service, path.join('timers.target.wants', nightly.timer)]) {
      const p = path.join(systemdDir(), f);
      if (fs.lstatSync(p, { throwIfNoEntry: false })) fs.unlinkSync(p);   // lstat: a dangling link counts
    }
  } catch (err) {
    return { ok: false, because: 'the board\'s pause check or nightly update could not be deleted: ' + ((err && err.message) || String(err)) };
  }
  const st = runner('systemctl', ['--user', 'stop', unit]);
  if (failed(st)) return { ok: false, because: 'systemd could not stop the board: ' + String(st.stderr || st.because || '').trim() };
  const dis = runner('systemctl', ['--user', 'disable', unit]);
  const target = boardUnitPath(kosmosHome);
  try {
    if (fs.existsSync(target)) fs.unlinkSync(target);
  } catch (err) {
    return { ok: false, because: 'the board unit could not be deleted: ' + ((err && err.message) || String(err)) };
  }
  runner('systemctl', ['--user', 'daemon-reload']);
  // A refused disable of a unit that had no file is not read from systemd's (localized) wording: nothing to disable.
  if (hadFile && failed(dis)) return { ok: false, because: 'the board unit is gone, but systemd could not disable it: ' + String(dis.stderr || dis.because || '').trim() };
  return { ok: true };
}

/* #4918 review 2: read the unit's MainPID and state with `systemctl show`, the machine-readable form, never the
   human `status` text (locale and format dependent). */
function loadedBoardJob(kosmosHome) {
  const unit = boardUnitName(kosmosHome);
  const r = runner('systemctl', ['--user', 'show', '-p', 'MainPID', '-p', 'ActiveState', unit]);
  if (!r || !r.ok || !r.stdout) return { ok: false };
  const pid = Number((String(r.stdout).match(/^MainPID=(\d+)$/m) || [])[1]);
  const state = (String(r.stdout).match(/^ActiveState=(\S+)$/m) || [])[1] || '';
  return { ok: true, pid: pid > 0 ? pid : null, active: state === 'active' };
}

function canRestart(kosmosHome) {
  const target = boardUnitPath(kosmosHome);
  if (!fs.existsSync(target)) {
    return { canRestart: false, because: 'this board has no systemd user service; restart it by hand' };
  }
  const job = loadedBoardJob(kosmosHome);
  if (!job.ok) {
    return { canRestart: false, because: 'could not read systemd board service status; restart it by hand' };
  }
  if (job.pid !== process.pid) {
    return { canRestart: false, because: 'this process is not the running systemd board service; restart it by hand' };
  }
  return {
    canRestart: true,
    because: 'the board is the kosmos-board systemd user service, so systemctl restart brings it back',
    via: 'systemd',
  };
}

function restart(kosmosHome) {
  const unit = boardUnitName(kosmosHome);
  const r = runner('systemctl', ['--user', 'restart', '--no-block', unit]);
  if (r && r.ok) return { ok: true };
  // review 27: a sentence a person can read, as the Mac and Windows arms return, not Node's "Command failed".
  return { ok: false, because: 'systemd did not restart the board service; restart it by hand with: systemctl --user restart ' + unit };
}

module.exports = {
  sandboxedWithoutSystemd,
  systemdDir,
  setSystemdDirForTests,
  boardUnitName,
  boardUnitPath,
  boardUnitFor,
  pauseCheckNames,
  pauseCheckUnitsFor,
  cloudUpdateNames,
  cloudUpdateUnitsFor,
  setCloudForTests,
  setLatchGoneForTests,
  tunnelStateToCarry,
  installBoard,
  removeBoard,
  loadedBoardJob,
  canRestart,
  restart,
  runner,
  setRunnerForTests,
};
