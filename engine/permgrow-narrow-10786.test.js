'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(require('node:os').tmpdir(), 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs (this file's own temp folder)

/* kosmos#10786: a terminal narrower than 80 columns narrows an agent's window and leaves it so when it closes. Every call
   but the last test's goes to a fake; that one runs a real tmux on its own socket. */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const pg = require('./permgrow');
const fleet = require('../test-support/fleet');
const ADA = fleet.install([fleet.agent('ada', { state: 'idle' })]).agents.find((c) => c.sessionName === 'ada');
const S = pg.windowOf(ADA).session;

const row = ({ id = '@1', session = S, win = 0, panes = 1, attached = 0, w = 40, h = 29, mark = '', by = 'latest' } = {}) => [id, session, win, panes, attached, '', 0, w, h, mark, by].join('\t');
function look(rows, over = {}, { start = '80x24', fail = false } = {}) {
  const calls = [];
  const tmux = (args) => {
    if (args[0] === 'list-windows') return { ran: true, status: 0, out: rows.join('\n') + '\n' };
    if (args[0] === 'show-options') return start == null ? { ran: true, status: 1, out: '' } : { ran: true, status: 0, out: start + '\n' };
    calls.push(args.join(' '));
    return { ran: true, status: fail ? 1 : 0, out: '' };
  };
  const done = pg.widenOnce({ roster: () => [ADA], tmux, busy: () => false, memory: pg.newMemory(), now: 1e6, ...over });
  return { calls, done };
}
const PUT = (size) => [`resize-window -t @1 -x ${size.split('x')[0]} -y ${size.split('x')[1]} ; set-option -w -t @1 -u window-size`];

test('a window left narrow goes back to the width agents start at, in one tmux call', () => {
  const lines = [];
  const r = look([row()], { log: (l) => lines.push(l) });
  assert.deepEqual(r.calls, PUT('80x29'));
  assert.equal(r.done[0].took, true);
  assert.match(lines[0], /widen .* from 40x29 to 80x29 done/);
  assert.deepEqual(look([row({ h: 12 })]).calls, PUT('80x24'), 'and a low one gets the start height');
  assert.deepEqual(look([row({ w: 79 })]).calls, PUT('80x29'));
  assert.equal(look([row()], {}, { fail: true }).done[0].took, false);
});

test('left alone, and why', () => {
  const none = (name, rows, over, tmux) => assert.deepEqual(look(rows, over, tmux).calls, [], name);
  none('wide enough', [row({ w: 80 })]);
  none('somebody looks at it', [row({ attached: 1 })]);
  none('somebody looks at it through another session', [row(), row({ session: 'other', attached: 1 })]);
  none('grown for a prompt: that goes back first', [row({ mark: '40x29@w1' })]);
  none('two panes', [row({ panes: 2 })]);
  none('a size set by hand', [row({ by: 'manual' })]);
  none('no agent of ours', [row({ session: 'somebody-else' })]);
  none('not a Claude agent', [row()], { roster: () => [{ ...ADA, runner: 'codex' }] });
  none('an agent Kosmos did not name', [row()], { roster: () => [{ ...ADA, isNamedOurs: false }] });
  none('a press is under way', [row()], { busy: () => true });
  none('whether a press is under way is not known', [row()], { busy: () => { throw new Error('x'); } });
  none('the roster could not be read', [row()], { roster: () => null });
  none('the brake', [row()], { off: true });
  none('a person starts every window this small', [row()], {}, { start: '40x20' });
});

test('a person who starts windows at another size gets theirs, never more than 80 columns', () => {
  assert.deepEqual(look([row()], {}, { start: '60x20' }).calls, PUT('60x29'));
  assert.deepEqual(look([row()], {}, { start: '200x50' }).calls, PUT('80x29'));
  assert.deepEqual(look([row()], {}, { start: null }).calls, PUT('80x29'), 'not told: what tmux starts at');
});

test('it looks once a minute, and reads the roster only when a window is narrow', () => {
  const memory = pg.newMemory();
  let asked = 0;
  const tmux = () => { asked += 1; return { ran: true, status: 0, out: row({ w: 80 }) + '\n' }; };
  const roster = () => { throw new Error('the roster must not be built'); };
  for (let at = 0; at < 180000; at += 3000) pg.widenOnce({ roster, tmux, memory, now: 1e6 + at });
  assert.equal(asked, 3);
  pg.widenOnce({ roster, tmux, memory, now: 5 });
  assert.equal(asked, 4, 'a clock set back does not stop it');
  assert.deepEqual(pg.widenOnce({ roster, tmux: () => ({ ran: false, status: null, out: '' }) }), [], 'no tmux');
});

const TMUX = ['/opt/homebrew/bin/tmux', '/usr/bin/tmux', '/usr/local/bin/tmux'].find((f) => fs.existsSync(f));
test('a real tmux: narrowed by a terminal, put back when it closed, and still free for the next terminal', { skip: !TMUX || process.platform === 'win32' ? 'no tmux here' : false }, async () => {
  const { spawnSync } = require('node:child_process');
  const { killServerAt } = require('../test-support/tmux-kill');
  const dir = fs.mkdtempSync('/tmp/pgw-');       // short: a socket path has a limit
  const env = { ...process.env, TERM: 'xterm-256color', LANG: 'en_US.UTF-8' };
  delete env.TMUX;
  const on = (sock) => (args) => { const r = spawnSync(TMUX, ['-S', path.join(dir, sock), '-f', '/dev/null', ...args], { env, encoding: 'utf8' }); return { ran: !r.error, status: r.status, out: r.stdout }; };
  const tmux = on('a');
  const outer = on('o');
  const size = () => tmux(['display-message', '-p', '-t', `=${S}:0`, '#{window_width} #{session_attached} #{window-size}']).out.trim();
  const until = async (want) => { for (let i = 0; i < 100 && size() !== want; i += 1) await new Promise((r) => setTimeout(r, 50)); assert.equal(size(), want); };
  const watch = () => outer(['new-session', '-d', '-s', 'o', '-x', '40', '-y', '30', `'${TMUX}' -S '${path.join(dir, 'a')}' attach -t '=${S}'`]);
  try {
    assert.equal(tmux(['new-session', '-d', '-s', S, 'sleep 120']).status, 0);
    await until('80 0 latest');
    watch();
    await until('40 1 latest');
    const widen = () => pg.widenOnce({ roster: () => [ADA], tmux, busy: () => false });
    assert.deepEqual(widen(), [], 'not while somebody looks');
    outer(['kill-session', '-t', 'o']);
    await until('40 0 latest');                  // CONTROL: closing it does not bring the width back
    assert.equal(widen().length, 1);
    await until('80 0 latest');
    watch();
    await until('40 1 latest');
  } finally {
    for (const s of ['o', 'a']) { try { killServerAt(TMUX, path.join(dir, s), { env, stdio: 'ignore' }); } catch { /* not started */ } }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});
