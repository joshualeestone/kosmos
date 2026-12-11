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

/* One window as tmux lists it: the format the module asks with, filled in by field name. */
const row = (over = {}) => {
  const v = { window_id: '@1', session_name: S, window_index: 0, window_panes: 1, session_attached: 0, session_group_attached: '', window_active_clients: 0,
    window_width: 40, window_height: 29, [pg.GROWN_OPT]: '', 'default-size': '80x24', ...over };
  return pg.WIDTH_ARGS.at(-1).replace(/#\{([^}]+)\}/g, (_, name) => { assert.ok(name in v, 'a field this test has no value for: ' + name); return String(v[name]); });
};
async function look(rows, over = {}, { own = '', fail = false, later = rows } = {}) {
  const calls = [];
  let lists = 0;
  const tmux = (args) => {
    if (args[0] === 'list-windows') { lists += 1; return { ran: true, status: 0, out: (lists === 1 ? rows : later).join('\n') + '\n' }; }
    if (args[0] === 'show-options') return own == null ? { ran: true, status: 1, out: '' } : { ran: true, status: 0, out: own };
    calls.push(args.join(' '));
    return { ran: true, status: fail ? 1 : 0, out: '' };
  };
  const done = await pg.widenOnce({ roster: async () => [ADA], tmux, busy: () => false, memory: pg.newMemory(), now: 1e9, ...over });
  return { calls, done };
}
const PUT = (size) => [`resize-window -t @1 -x ${size.split('x')[0]} -y ${size.split('x')[1]} ; set-option -w -t @1 -u window-size`];

test('a window left narrow goes back to the width agents start at, in one tmux call', async () => {
  const lines = [];
  const r = await look([row()], { log: (l) => lines.push(l) });
  assert.deepEqual(r.calls, PUT('80x29'));
  assert.equal(r.done[0].took, true);
  assert.match(lines[0], /widen .* from 40x29 to 80x29 done/);
  assert.deepEqual((await look([row({ window_height: 12 })])).calls, PUT('80x24'), 'and a low one gets the start height');
  assert.deepEqual((await look([row({ window_width: 79 })])).calls, PUT('80x29'));
});

test('left alone, and why', async () => {
  const none = async (name, rows, over, tmux) => assert.deepEqual((await look(rows, over, tmux)).calls, [], name);
  await none('wide enough', [row({ window_width: 80 })]);
  await none('somebody looks at it', [row({ session_attached: 1 })]);
  await none('somebody looks at it through another session, whichever is listed first', [row(), row({ session_name: 'other', session_attached: 1 })]);
  await none('the same, the other way round', [row({ session_name: 'other', session_attached: 1 }), row()]);
  await none('somebody began to look while the agents were read', [row()], {}, { later: [row({ session_attached: 1 })] });
  await none('grown for a prompt: that goes back first', [row({ [pg.GROWN_OPT]: '40x29@w1' })]);
  await none('a mark that does not read', [row({ [pg.GROWN_OPT]: 'odd' })]);
  await none('two panes', [row({ window_panes: 2 })]);
  await none('somebody chose how it is sized', [row()], {}, { own: 'manual\n' });
  await none('the same, another way', [row()], {}, { own: 'smallest\n' });
  await none('whether somebody did is not known', [row()], {}, { own: null });
  await none('no agent of ours', [row({ session_name: 'somebody-else' })]);
  await none('not a Claude agent', [row()], { roster: () => [{ ...ADA, runner: 'codex' }] });
  await none('an agent Kosmos did not name', [row()], { roster: () => [{ ...ADA, isNamedOurs: false }] });
  await none('a press is under way', [row()], { busy: () => true });
  await none('whether a press is under way is not known', [row()], { busy: () => { throw new Error('x'); } });
  await none('the roster could not be read', [row()], { roster: () => null });
  await none('the brake', [row()], { off: true });
  await none('a person starts windows this small', [row({ 'default-size': '40x20' })]);
});

test('a person who starts windows at another size gets theirs, never more than 80 columns', async () => {
  assert.deepEqual((await look([row({ 'default-size': '60x20' })])).calls, PUT('60x29'));
  assert.deepEqual((await look([row({ 'default-size': '200x50' })])).calls, PUT('80x29'));
  assert.deepEqual((await look([row({ 'default-size': '' })])).calls, PUT('80x29'), 'a tmux that does not say: what it starts at');
});

test('it looks once a minute, and reads the roster only when a window is narrow', async () => {
  const memory = pg.newMemory();
  let asked = 0;
  const tmux = () => { asked += 1; return { ran: true, status: 0, out: row({ window_width: 80 }) + '\n' }; };
  const roster = () => { throw new Error('the roster must not be built'); };
  for (let at = 0; at < 180000; at += 3000) await pg.widenOnce({ roster, tmux, memory, now: 1e6 + at });
  assert.equal(asked, 3);
  await pg.widenOnce({ roster, tmux, memory, now: 5 });
  assert.equal(asked, 4, 'a clock set back does not stop it');
  assert.deepEqual(await pg.widenOnce({ roster, tmux: () => ({ ran: true, status: 1, out: row() + '\n' }) }), [], 'a listing that failed is not read');
});

test('a window tmux will not widen is said once, not every minute, and tried again later', async () => {
  const memory = pg.newMemory();
  const lines = [];
  const at = (now, fail) => look([row()], { memory, now, log: (l) => lines.push(l) }, { fail });
  for (let i = 0; i < 10; i += 1) await at(1e9 + i * pg.WIDEN_EVERY_MS, true);
  assert.equal(lines.length, 1);
  await at(1e9 + pg.WIDEN_RETRY_MS, false);
  assert.match(lines[1], /done/);
});

test('a prompt given up on at the narrow width is looked at again', async () => {
  const memory = pg.newMemory();
  memory.settled.set('ada', 't1');
  memory.settled.set('bo', 't1');
  await look([row()], { memory });
  assert.deepEqual([...memory.settled.keys()], ['bo']);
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
    const widen = () => pg.widenOnce({ roster: async () => [ADA], tmux, busy: () => false });
    assert.deepEqual(await widen(), [], 'not while somebody looks');
    outer(['kill-session', '-t', 'o']);
    await until('40 0 latest');                  // CONTROL: closing it does not bring the width back
    tmux(['set-option', '-t', S, 'default-size', '40x20']);
    assert.deepEqual(await widen(), [], "the session's own start size is read");
    tmux(['set-option', '-t', S, 'default-size', '70x20']);
    tmux(['set-option', '-w', '-t', `${S}:0`, 'window-size', 'smallest']);
    assert.deepEqual(await widen(), [], "and the window's own sizing");
    tmux(['set-option', '-w', '-t', `${S}:0`, '-u', 'window-size']);
    tmux(['set-option', '-t', S, '-u', 'default-size']);
    assert.equal((await widen()).length, 1);
    await until('80 0 latest');
    watch();
    await until('40 1 latest');
  } finally {
    for (const s of ['o', 'a']) { try { killServerAt(TMUX, path.join(dir, s), { env, stdio: 'ignore' }); } catch { /* not started */ } }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});
