'use strict';
/**
 * kosmos#11825 item 1: the words for `kosmos after-restart` (engine/afterrestart.js gather(), GET
 * /api/board/after-restart), shared by install/kosmos and tools/windows/kosmos-cli.js so the two say the same thing.
 * Pure: the same answer always gives the same lines and code.
 *
 * code: 0 when everything it read is fine, 1 when something is wrong (a task or an agent's job missing or switched
 * off, a damaged file not put back), 4 when nothing is known to be wrong but some part could not be read. 1 wins over
 * 4, as `kosmos agent check`'s codes.
 */
const startcheckwords = require('./startcheckwords');

const WATCHDOG = 'Kosmos\\board-watchdog';
const BOARD = 'Kosmos\\board';

function taskLines(t, mark) {
  if (!t || t.windows !== true) return ['Scheduled tasks: none on this computer; Kosmos uses them only on Windows.'];
  const out = ['Scheduled tasks:'];
  const b = t.board || {};
  if (b.known !== true) {
    mark(4); out.push('- Kosmos could not read the task that starts it when you sign in (' + BOARD + ')' + because(b) + '.');
  } else if (b.registered !== true) {
    mark(1); out.push('- The task that starts Kosmos when you sign in (' + BOARD + ') is missing, so Kosmos will not start by itself after the next restart.');
  } else if (b.enabled === false) {
    mark(1); out.push('- The task that starts Kosmos when you sign in (' + BOARD + ') is switched off, so Kosmos will not start by itself after the next restart. Settings has the switch.');
  } else if (b.enabled === true) {
    out.push('- The task that starts Kosmos when you sign in (' + BOARD + ') is there and switched on.');
  } else {
    mark(4); out.push('- The task that starts Kosmos when you sign in (' + BOARD + ') is there, but Kosmos could not read whether it is switched on.');
  }
  const w = t.watchdog || {};
  if (w.known !== true) {
    mark(4); out.push('- Kosmos could not read the task that restarts it if it stops (' + WATCHDOG + ')' + because(w) + '.');
  } else if (w.registered !== true) {
    mark(1); out.push('- The task that restarts Kosmos if it stops (' + WATCHDOG + ') is missing. Kosmos registers it again the next time it starts.');
  } else {
    out.push('- The task that restarts Kosmos if it stops (' + WATCHDOG + ') is there.');
  }
  return out;
}

function because(x) {
  return x && typeof x.because === 'string' && x.because ? ': ' + x.because.replace(/[.\s]+$/, '') : '';
}

function agentLines(a, mark) {
  if (!a || a.known !== true || !Array.isArray(a.list)) {
    mark(4); return ['Kosmos could not read which of your agents start on their own.'];
  }
  if (!a.list.length) return ['Agents: none on this computer.'];
  const on = a.list.filter((x) => x.job === true);
  const off = a.list.filter((x) => x.job === false);
  const unknown = a.list.filter((x) => x.job !== true && x.job !== false);
  const names = (xs) => xs.map((x) => x.shownAs || x.name).join(', ');
  const out = [];
  if (on.length) out.push('Start on their own after a restart: ' + names(on) + '.');
  if (off.length) { mark(1); out.push('No job starts ' + (off.length === 1 ? 'this agent' : 'these agents') + ' after a restart: ' + names(off) + '.'); }
  if (unknown.length) { mark(4); out.push('Kosmos could not tell whether ' + (unknown.length === 1 ? 'this agent starts' : 'these agents start') + ' on its own: ' + names(unknown) + '.'); }
  return out;
}

function storeMark(r, mark) {
  if (!r || r.ran !== true) { mark(4); return; }
  const damaged = Number.isInteger(r.damaged) && r.damaged > 0 ? r.damaged : 0;
  const restored = Number.isInteger(r.restored) && r.restored > 0 ? r.restored : 0;
  if (damaged > restored) mark(1);
  if ((Number.isInteger(r.unread) && r.unread > 0) || r.checked !== true) mark(4);
}

function deliveredLines(d, mark) {
  if (!d || d.known !== true) { mark(4); return ['Kosmos could not read its message record, so it cannot say which message it delivered last.']; }
  const m = d.last;
  if (!m) return ['Kosmos has not delivered a message to an agent yet.'];
  return ['The last message Kosmos delivered: from ' + (m.from || 'someone') + ' to ' + (m.to || 'an agent') + ' at ' + m.at
    + (m.kept ? ' (it was kept on a usage limit and typed when the limit lifted).' : '.')];
}

/** { lines, code } for one answer from GET /api/board/after-restart. */
function renderLines(j) {
  let code = 0;
  const mark = (c) => { if (c === 1) code = 1; else if (c === 4 && code === 0) code = 4; };
  if (!j || typeof j !== 'object') return { lines: ['Kosmos gave an answer we could not read about this restart.'], code: 4 };
  const lines = ['Kosmos ' + (typeof j.version === 'string' && j.version ? j.version + ' ' : '') + 'is running and answered.'];
  lines.push(...taskLines(j.tasks, mark));
  lines.push(...agentLines(j.agents, mark));
  storeMark(j.store, mark);
  lines.push(...startcheckwords.renderLines(j.store));
  lines.push(...deliveredLines(j.delivered, mark));
  return { lines, code };
}

const CHECK_HINT = 'To see that every agent answers, run kosmos after-restart --check (it asks each running agent for a turn, so it uses some of each one\'s limit).';

module.exports = { renderLines, CHECK_HINT };
