'use strict';
/**
 * kosmos#11825 item 1: the words for `kosmos after-restart` (engine/afterrestart.js gather(), GET
 * /api/board/after-restart), shared by install/kosmos and tools/windows/kosmos-cli.js so the two say the same thing.
 * Pure: the same answer always gives the same lines and code, and an answer of the wrong shape gives lines, never a
 * throw.
 *
 * code: 0 when nothing it read is wrong, 1 when something is (a task missing, an agent that will not come back after a
 * restart, a damaged file not put back), 4 when nothing is known to be wrong but some part could not be read. 1 wins
 * over 4, as `kosmos agent check`'s codes. A sign-in task the person switched off is their choice (Settings has the
 * switch), so it is said and is not called wrong.
 */
const startcheckwords = require('./startcheckwords');

const WATCHDOG = 'Kosmos\\board-watchdog';
const BOARD = 'Kosmos\\board';

const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const strings = (x) => (Array.isArray(x) ? x.filter((n) => typeof n === 'string' && n) : []);

function because(x) {
  return typeof x.because === 'string' && x.because ? ': ' + x.because.replace(/[.\s]+$/, '') : '';
}

function taskLines(t, mark) {
  if (t.windows !== true) return ['Scheduled tasks: none on this computer; Kosmos uses them only on Windows.'];
  const out = ['Scheduled tasks:'];
  const b = obj(t.board);
  const boardOn = b.known === true && b.registered === true && b.enabled === true;
  const boardOff = b.known === true && b.registered === true && b.enabled === false;
  if (b.known !== true) {
    mark(4); out.push('- Kosmos could not read the task that starts it when you sign in (' + BOARD + ')' + because(b) + '.');
  } else if (b.registered !== true) {
    mark(1); out.push('- The task that starts Kosmos when you sign in (' + BOARD + ') is missing, so Kosmos will not start by itself after the next restart.');
  } else if (boardOff) {
    out.push('- The task that starts Kosmos when you sign in (' + BOARD + ') is switched off, so Kosmos does not start by itself after a restart. Settings has the switch.');
  } else if (boardOn) {
    out.push('- The task that starts Kosmos when you sign in (' + BOARD + ') is there and switched on.');
  } else {
    mark(4); out.push('- The task that starts Kosmos when you sign in (' + BOARD + ') is there, but Kosmos could not read whether it is switched on.');
  }
  const w = obj(t.watchdog);
  if (w.known !== true) {
    mark(4); out.push('- Kosmos could not read the task that restarts it if it stops (' + WATCHDOG + ')' + because(w) + '.');
  } else if (w.registered === true && boardOff) {
    out.push('- The task that restarts Kosmos if it stops (' + WATCHDOG + ') is there, and does nothing while the sign-in task is switched off.');
  } else if (w.registered === true && w.enabled === false) {
    /* Kosmos never switches it off (win32board writes it always on), so off is someone's hand in Task Scheduler. */
    mark(1); out.push('- The task that restarts Kosmos if it stops (' + WATCHDOG + ') is switched off, so nothing restarts Kosmos if it stops.');
  } else if (w.registered === true && w.enabled === true) {
    out.push('- The task that restarts Kosmos if it stops (' + WATCHDOG + ') is there and switched on.');
  } else if (w.registered === true) {
    mark(4); out.push('- The task that restarts Kosmos if it stops (' + WATCHDOG + ') is there, but Kosmos could not read whether it is switched on.');
  } else if (boardOff) {
    out.push('- The task that restarts Kosmos if it stops (' + WATCHDOG + ') is not there; nothing needs it while the sign-in task is switched off.');
  } else {
    mark(1); out.push('- The task that restarts Kosmos if it stops (' + WATCHDOG + ') is missing, so nothing restarts Kosmos if it stops.');
  }
  return out;
}

function agentLines(a, mark) {
  if (a.known !== true) { mark(4); return ['Kosmos could not read which of your agents start on their own.']; }
  const on = strings(a.on);
  const off = strings(a.off);
  const missing = strings(a.missing);
  const unknown = strings(a.unknown);
  const out = [];
  /* kosmos#11928: the switches the board could not read (switchNotRead) are taken out of `on` and said apart, in words
     that promise no later read. An older board sends no such list, so it keeps the sentence that covers them all. */
  const switchNotRead = a.switchesPartial === true ? strings(a.switchNotRead) : [];
  const split = switchNotRead.length > 0;
  for (const n of switchNotRead) { const i = on.lastIndexOf(n); if (i >= 0) on.splice(i, 1); }   // one each: two agents can share a shown name
  const onWords = a.switchesUnread === true ? 'Have a job to start them after a restart (Kosmos could not read whether it is switched on): '
    : a.switchesPartial === true && !split ? 'Have a job to start them after a restart (Kosmos could not read whether each is switched on): '
      : 'Start on their own after a restart: ';
  if (on.length) out.push(onWords + on.join(', ') + '.');
  if (switchNotRead.length) out.push('Have a job to start them after a restart, but Kosmos could not read whether each is switched on: ' + switchNotRead.join(', ') + '.');
  if (a.switchesUnread === true || a.switchesPartial === true) mark(4);
  if (off.length) out.push('Their job is switched off, so they do not start by themselves after a restart: ' + off.join(', ') + '.');
  if (missing.length) { mark(1); out.push('Will not come back by themselves after a restart (no job starts them): ' + missing.join(', ') + '.'); }
  const noFolder = strings(a.noFolder);
  if (noFolder.length) { mark(1); out.push('Have a job but their folder is gone, so they cannot start after a restart: ' + noFolder.join(', ') + '.'); }
  if (unknown.length) { mark(4); out.push('Kosmos could not check whether these start on their own: ' + unknown.join(', ') + '.'); }
  const notRead = Number.isInteger(a.notRead) && a.notRead > 0 ? a.notRead : 0;
  if (notRead) { mark(4); out.push('Kosmos could not tell yet whether ' + (notRead === 1 ? '1 more agent starts on its own.' : notRead + ' more agents start on their own.')); }
  if (!out.length) {
    out.push(Number.isInteger(a.hiddenNotRead) && a.hiddenNotRead > 0
      ? 'No agent starts on its own on this computer, apart from any you asked Kosmos not to remind you about.'
      : 'No agent starts on its own on this computer.');
  }
  return out;
}

function storeMark(r, mark) {
  if (r.ran !== true) { mark(4); return; }
  const damaged = Number.isInteger(r.damaged) && r.damaged > 0 ? r.damaged : 0;
  const restored = Number.isInteger(r.restored) && r.restored > 0 ? r.restored : 0;
  if (damaged > restored) mark(1);
  if ((Number.isInteger(r.unread) && r.unread > 0) || r.checked !== true) mark(4);
}

function deliveredLines(d, mark) {
  if (d.known !== true) { mark(4); return ['Kosmos could not read its message record, so it cannot say which message it delivered last.']; }
  const m = d.last && typeof d.last === 'object' ? d.last : null;
  if (!m) return ['Kosmos has not delivered a message from one agent to another yet.'];
  const name = (shown, raw, fallback) => (typeof shown === 'string' && shown ? shown : typeof raw === 'string' && raw ? raw : fallback);
  const at = typeof m.atLocal === 'string' && m.atLocal ? m.atLocal : typeof m.at === 'string' ? m.at : 'a time it did not record';
  return ['The last message Kosmos delivered from one agent to another: from ' + name(m.fromShown, m.from, 'someone') + ' to ' + name(m.toShown, m.to, 'an agent') + ' at ' + at
    + (m.kept === true ? ' (it was kept for a while and typed later).' : '.')];
}

/* kosmos#12055: when Kosmos was last alive before this start. Information only, so it never changes the code: a crash is
   not called wrong (1), because it has already happened and nothing checked after the restart undoes it, and a time that
   could not be read is not 4, because nothing a person checks after a restart depends on it. An older board sends no
   such part: no line. Who started the board is not said: install/kosmos marks the installer's own starts as a person's.
   `windows` is the answer's own tasks.windows, so the fast startup clause is said only where it applies. */
function lastRunLines(r, windows) {
  if (r === undefined) return [];
  const p = obj(r);
  if (p.known !== true) return ['Kosmos could not read when it was last alive before this start.'];
  const t = (local, raw) => (typeof local === 'string' && local ? local : typeof raw === 'string' && raw ? raw : null);
  const started = t(p.startedLocal, p.startedAt) || 'a time it did not record';
  const alive = t(p.lastAliveLocal, p.lastAliveAt);
  const boot = t(p.bootLocal, p.bootAt);
  if (!alive) {
    return [p.lastAliveUnusable === true
      ? 'The last time Kosmos noted it was alive is later than this start (at ' + started + '), so this computer\'s clock moved and that time is not given.'
      : 'Kosmos has no last-alive time from before this start (at ' + started + '). On a Mac or Linux the record is removed when Kosmos is stopped on purpose (kosmos stop, kosmos restart, or an update, which runs them); otherwise this is the first start Kosmos recorded here, or the record could not be read.'];
  }
  const precision = ' Kosmos notes this once a minute while it runs, so it stopped within about a minute after that time (later, if the computer was asleep then).';
  if (p.aliveBeforeBoot === true && boot) {
    return ['Kosmos was last alive at ' + alive + '. The computer then restarted (it reports starting at ' + boot + '), and Kosmos started again at ' + started + '.' + precision];
  }
  if (p.aliveBeforeBoot === false && boot) {
    return ['Kosmos was last alive at ' + alive + ' and started again at ' + started + '. The computer reports no restart in between (it last started at ' + boot + '). If that is right, Kosmos stopped while the computer stayed on: a crash, an update, a switch to another Kosmos, signing out, or someone quitting it.'
      + (windows === true ? ' On Windows, shutting down with fast startup on does not count as a restart here.' : '') + precision];
  }
  return ['Kosmos was last alive at ' + alive + ' and started again at ' + started + '.' + precision];
}

/** The exit with --check: `read` is renderLines' code (0, 1 or 4), `check` the agent check's exit. A wrong read is 1
    whatever the check says; then the check's own 2 and 3; a code it never gives is 1. install/kosmos
    _after_restart_code is the bash copy, held to this one by server.afterrestart-11825.test.js. */
function combineCodes(read, check) {
  if (read === 1 || check === 1 || ![0, 2, 3, 4].includes(check)) return 1;
  if (check === 2 || check === 3) return check;
  return check === 4 || read === 4 ? 4 : 0;
}

/** { lines, code } for one answer from GET /api/board/after-restart. */
function renderLines(j) {
  if (!j || typeof j !== 'object' || Array.isArray(j)) return { lines: ['Kosmos gave an answer we could not read about this restart.'], code: 4 };
  let code = 0;
  const mark = (c) => { if (c === 1) code = 1; else if (c === 4 && code === 0) code = 4; };
  const lines = ['Kosmos ' + (typeof j.version === 'string' && j.version ? j.version + ' ' : '') + 'is running and answered.'];
  lines.push(...lastRunLines(j.lastRun, obj(j.tasks).windows === true));
  lines.push(...taskLines(obj(j.tasks), mark));
  lines.push(...agentLines(obj(j.agents), mark));
  storeMark(obj(j.store), mark);
  lines.push(...startcheckwords.renderLines(j.store));
  lines.push(...deliveredLines(obj(j.delivered), mark));
  return { lines, code };
}

const CHECK_HINT = 'To see that every agent answers, an agent runs kosmos after-restart --check from its own session (it asks each other running agent for a turn, so it uses some of each one\'s limit).';

module.exports = { renderLines, CHECK_HINT, combineCodes };
