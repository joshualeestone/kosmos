'use strict';
require('./test-support/tmpscope-outside-home');   // first: every mkdtemp in this file lands in a per-process dir removed on exit (#4273)

/*
 * kosmos#10781 slice 3b, end to end: the SHIPPED bin/agent-supervisor.sh against a REAL tmux on a private socket in
 * this test's own folder (as supervisor.macrestart-8988.test.js does). With the hold on, the held copy prints
 * Anthropic's refusal and exits 1, as Claude Code does when its version is below the minimum. Its pane's last lines are
 * kept by the pane-died hook; the next start records the version asked for and starts the person's own copy, not the
 * refused one, and removes the kept screen. A person's own copy dying the same way keeps nothing.
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { killServerAt } = require('./test-support/tmux-kill');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs the supervisor (bin/agent-supervisor.sh) and a real tmux through /bin/bash');

const REPO = __dirname;
const SHIPPED = process.env.SUPERVISOR_UNDER_TEST || path.join(REPO, 'bin', 'agent-supervisor.sh');
const REAL_TMUX = (() => {
  for (const p of ['/opt/homebrew/bin/tmux', '/usr/local/bin/tmux', '/usr/bin/tmux']) if (fs.existsSync(p)) return p;
  const r = spawnSync('/bin/sh', ['-c', 'command -v tmux'], { encoding: 'utf8' });
  return r.status === 0 && r.stdout.trim() ? r.stdout.trim() : null;
})();
const SKIP = SKIP_POSIX_SHELL || (REAL_TMUX ? false : 'no tmux on this machine');
const NAME = 'heldupd10781';
const REFUSAL = [
  'It looks like your version of Claude Code (2.1.353) needs an update.',
  'A newer version (2.1.360 or higher) is required to continue.',
  '',
  'To update, please run:',
  '    claude update',
];

function fixture(tag, { hold = true, heldExit = 1 } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hu-' + tag)));
  for (const dir of ['bin', 'data', 'work', 'shim', 'home']) fs.mkdirSync(path.join(root, dir), { recursive: true });
  fs.symlinkSync(SHIPPED, path.join(root, 'bin', 'agent-supervisor.sh'));
  fs.symlinkSync(path.join(REPO, 'engine'), path.join(root, 'engine'));
  const sock = path.join(root, 's');
  const tmux = path.join(root, 'tmux.sh');
  fs.writeFileSync(tmux, `#!/bin/bash\nexec ${JSON.stringify(REAL_TMUX)} -S ${JSON.stringify(sock)} -f /dev/null "$@"\n`, { mode: 0o755 });
  const refuse = (version) => [
    '#!/bin/bash',
    `[ "\${1:-}" = --version ] && { echo "${version} (Claude Code)"; exit 0; }`,
    ...REFUSAL.map((l) => `printf '%s\\n' ${JSON.stringify(l)} >&2`),
    '/bin/sleep 0.3',
    `exit ${heldExit}`,
  ].join('\n') + '\n';
  // The person's own copy: refuses too when told (own-refuses), else stays up.
  const own = path.join(root, 'own.sh');
  fs.writeFileSync(own, [
    '#!/bin/bash',
    '[ "${1:-}" = --version ] && { echo "2.1.360 (Claude Code)"; exit 0; }',
    `if [ -f ${JSON.stringify(path.join(root, 'own-refuses'))} ]; then`,
    ...REFUSAL.map((l) => `  printf '%s\\n' ${JSON.stringify(l)} >&2`),
    '  /bin/sleep 0.3; exit 1',
    'fi',
    'exec /bin/sleep 60',
  ].join('\n') + '\n', { mode: 0o755 });
  const held = path.join(root, 'data', 'Kosmos', 'claude-held');
  fs.mkdirSync(path.join(held, '2.1.353'), { recursive: true });
  fs.writeFileSync(path.join(held, 'settings.json'), JSON.stringify({ on: hold }));
  fs.writeFileSync(path.join(held, 'current'), '2.1.353\n');
  fs.writeFileSync(path.join(held, '2.1.353', 'claude'), refuse('2.1.353'), { mode: 0o755 });
  fs.writeFileSync(path.join(root, 'shim', 'sleep'), '#!/bin/bash\n/bin/sleep 0.1\n', { mode: 0o755 });
  const env = {
    PATH: path.join(root, 'shim') + ':' + process.env.PATH,
    HOME: path.join(root, 'home'),
    TMUX_TMPDIR: root,
    AGENT_WORKFORCE_HOME: root,
    AGENT_WORKFORCE_DATA: path.join(root, 'data'),
    AGENT_WORKFORCE_CLAUDE_CONFIG: path.join(root, 'home', '.claude.json'),
    CLAUDE_CONFIG_DIR: path.join(root, 'home', '.claude'),
    KOSMOS_AGENT_BROWSER: 'off',
    LANG: 'en_US.UTF-8',
  };
  const args = [path.join(root, 'bin', 'agent-supervisor.sh'), NAME, path.join(root, 'work'), own, tmux, '', '', 'claude'];
  const kids = [];
  let err = '';
  const start = () => {
    const c = spawn('/bin/bash', args, { env, stdio: ['ignore', 'ignore', 'pipe'] });
    c.stderr.on('data', (d) => { err += d; });
    kids.push(c);
    return c;
  };
  const ends = (child, ms = 20000) => new Promise((resolve, reject) => {
    if (child.exitCode !== null || child.signalCode !== null) return resolve();
    const t = setTimeout(() => reject(new Error('the supervisor did not exit within ' + ms + ' ms')), ms);
    child.on('exit', () => { clearTimeout(t); resolve(); });
  });
  const tx = (...a) => spawnSync(tmux, a, { encoding: 'utf8', env });
  const alive = () => tx('has-session', '-t', '=' + NAME).status === 0;
  const until = async (fn, what) => {
    for (let i = 0; i < 400; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 50)); }
    assert.fail('timed out waiting for ' + what);
  };
  const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
  const record = () => readJson(path.join(held, 'agents', NAME + '.json'));
  const required = () => readJson(path.join(held, 'required.json'));
  const screen = path.join(root, 'data', 'Kosmos', 'runs', NAME + '.screen');
  const died = path.join(root, 'data', 'Kosmos', 'runs', NAME + '.died');
  const noisy = () => /command not found|syntax error|unbound variable/i.test(err) ? err : '';
  const cleanup = () => {
    for (const c of kids) if (c.exitCode === null && c.signalCode === null) c.kill('SIGKILL');
    try { killServerAt(REAL_TMUX, sock, { env, stdio: 'ignore' }); } catch { /* no server, or already gone */ }
    try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ }
  };
  return { root, start, ends, alive, until, record, required, screen, died, noisy, cleanup };
}

test('#10781 3b: a held copy Anthropic refuses is not started again; the next start runs the person\'s own copy', { skip: SKIP }, async () => {
  const f = fixture('r');
  try {
    const one = f.start();
    await f.until(() => f.record() && f.record().copy === 'held', 'the held start');
    await f.ends(one);   // the held copy refused and exited; the hook closed its pane
    assert.ok(fs.existsSync(f.died), 'CONTROL: the death was recorded, so the hook ran');
    assert.match(fs.readFileSync(f.screen, 'utf8'), /is required to continue/, 'the hook kept the held pane\'s last lines');
    assert.equal(fs.statSync(f.screen).mode & 0o077, 0, 'the kept screen is private to this user');
    const kept = fs.readFileSync(f.screen, 'utf8').replace(/\n$/, '').split('\n');
    assert.ok(kept.length <= 12 && kept.every((l) => l.trim()), 'only the last 12 non-blank lines are kept: ' + kept.length);
    assert.equal(f.required(), null, 'nothing is decided until the next start reads the screen');
    f.start();   // launchd's restart
    await f.until(() => f.record() && f.record().why === 'held-below-required', 'the start on the person\'s own copy');
    assert.equal(f.required().version, '2.1.360');
    assert.equal(f.record().copy, 'own');
    assert.equal(fs.existsSync(f.screen), false, 'the kept screen is removed once read');
    await f.until(f.alive, 'the agent running on the person\'s own copy');
    assert.equal(f.noisy(), '', 'the supervisor printed a shell error');
  } finally { f.cleanup(); }
});

test('#10781 3b: the person\'s own copy dying with the same words keeps no screen and records nothing', { skip: SKIP }, async () => {
  const f = fixture('o', { hold: false });
  try {
    fs.writeFileSync(path.join(f.root, 'own-refuses'), '');
    const one = f.start();
    await f.ends(one);
    assert.ok(fs.existsSync(f.died), 'CONTROL: the death was recorded, so the hook ran');
    assert.equal(fs.existsSync(f.screen), false, 'no screen is written for a copy that is not held');
    assert.equal(f.required(), null);
    assert.equal(f.noisy(), '', 'the supervisor printed a shell error');
  } finally { f.cleanup(); }
});

test('#10781 3b: with the hold on, the person\'s own copy (already moved to) refusing keeps no screen and raises nothing', { skip: SKIP }, async () => {
  const f = fixture('h');
  try {
    const held = path.join(f.root, 'data', 'Kosmos', 'claude-held');
    fs.writeFileSync(path.join(held, 'required.json'), JSON.stringify({ version: '2.1.360', at: new Date().toISOString() }));
    fs.writeFileSync(path.join(f.root, 'own-refuses'), '');
    const one = f.start();
    await f.until(() => f.record() && f.record().why === 'held-below-required', 'the start on the person\'s own copy');
    await f.ends(one);
    assert.ok(fs.existsSync(f.died), 'CONTROL: the death was recorded, so the hook ran');
    assert.equal(fs.existsSync(f.screen), false, 'no screen is written for the person\'s own copy, hold on or not');
    assert.equal(f.required().version, '2.1.360', 'the ask is unchanged');
    assert.equal(f.noisy(), '', 'the supervisor printed a shell error');
  } finally { f.cleanup(); }
});

test('#10781 3b: the same words from a held copy that exits any other way are not a refusal', { skip: SKIP }, async () => {
  const f = fixture('x', { heldExit: 2 });
  try {
    const one = f.start();
    await f.until(() => f.record() && f.record().copy === 'held', 'the held start');
    await f.ends(one);
    assert.match(fs.readFileSync(f.died, 'utf8'), / status 2\n$/, 'CONTROL: it exited with status 2');
    assert.equal(fs.existsSync(f.screen), false, 'no screen is kept for any exit but status 1');
    fs.writeFileSync(f.screen, 'It looks like your version of Claude Code (2.1.353) needs an update.\nA newer version (2.1.360 or higher) is required to continue.\n');
    f.start();   // a refusal screen left beside a status-2 death: the next start's own gate refuses it too
    await f.until(() => !fs.existsSync(f.screen), 'the next start reading the screen');
    await f.until(() => f.record() && f.record().copy === 'held', 'the next start, on the held copy again');
    assert.equal(f.required(), null, 'no ask recorded');
    assert.equal(f.noisy(), '', 'the supervisor printed a shell error');
  } finally { f.cleanup(); }
});
