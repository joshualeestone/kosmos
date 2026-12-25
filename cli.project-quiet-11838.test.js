'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11838: `kosmos project quiet`, in both CLIs, against a real sandboxed board. An agent sets a window on a site
 * with one command; a merge or push helper runs `--check <site>` and is refused (exit 4) with the window's owner and end
 * time while it is open, and gets exit 0 when nothing covers the site. Every error is 1 or 2, never 0, so a helper that
 * merges only on 0 never merges on a failed check.
 *
 *   node --test cli.project-quiet-11838.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-project-quiet-11838-')));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
require('./test-support/faketmux-win').serveOnWindows();   // kosmos#8378: fake tmux's reads on Windows, where its script cannot run
const { start, server } = require('./server');
const projects = require('./engine/projects');
const sendertoken = require('./engine/sendertoken');
const fleet = require('./test-support/fleet');
const cli = require('./tools/windows/kosmos-cli');

let base;
let board;
let tokenA;   // the window's owner
let tokenB;   // another agent
let members;  // both are on every project here
test.before(async () => {
  board = fleet.install([fleet.agent('qa-owner', { state: 'idle', displayName: 'Owner Q' }), fleet.agent('qa-other', { state: 'idle', displayName: 'Other Q' })]);
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  const sess = (prefix) => (board.agents.find((c) => (c.sessionName || '').startsWith(prefix)) || {}).sessionName;
  const a = sendertoken.mint(sess('qa-owner'));
  const b = sendertoken.mint(sess('qa-other'));
  assert.ok(a.ok && b.ok, 'fixture: no token was minted');
  tokenA = a.token;
  tokenB = b.token;
  members = [sess('qa-owner'), sess('qa-other')];
});
test.after(() => {
  try { board.restore(); } catch { /* best effort */ }
  try { server.closeAllConnections(); server.close(); } catch { /* best effort */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

// ── Windows: tools/windows/kosmos-cli.js ──────────────────────────────────
async function win(argv, token = null) {
  const out = []; const err = [];
  const code = await cli.main(argv, {
    env: {}, url: base,
    hook: { resolveUrl: () => base, readBoardToken: () => null, agentToken: () => token },
    out: (s) => out.push(s), err: (s) => err.push(s),
  });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

test('#11838 Windows: set, check refuses with owner and end, another agent cannot end it, the owner can, check opens', async () => {
  const p = projects.create({ name: 'Win Quiet', agents: members });
  const open0 = await win(['project', 'quiet', p.id, '--check', 'staging']);
  assert.equal(open0.code, 0, open0.err);
  assert.equal(open0.out, 'open: no quiet window on staging right now');

  const set = await win(['project', 'quiet', p.id, 'staging', '--until', '90m', '0.8.76 staging cut'], tokenA);
  assert.equal(set.code, 0, set.err);
  assert.match(set.out, /^Quiet window on staging until \S+Z, and the room is told\. A helper running: kosmos project quiet \S+ --check staging now exits 4 until then\./);

  const held = await win(['project', 'quiet', p.id, '--check', 'staging']);
  assert.equal(held.code, 4, held.out + held.err);
  assert.match(held.out, /^QUIET: staging until \S+Z \((89|90) min from now\), set by Owner Q: "0\.8\.76 staging cut"\n\s*Do not merge or push to it until the window ends, or ask whoever set it\.$/);
  assert.equal((await win(['project', 'quiet', p.id, '--check', 'main'])).code, 0, 'another site is open');
  assert.equal((await win(['project', 'quiet', p.id, '--check'])).code, 4, 'no site: any open window is a 4');

  const steal = await win(['project', 'quiet', p.id, 'staging', '--end'], tokenB);
  assert.equal(steal.code, 1);
  assert.match(steal.err, /^Kosmos could not change that quiet window: Owner Q set the quiet window on staging; only they can end it early/);
  const ended = await win(['project', 'quiet', p.id, 'staging', '--end'], tokenA);
  assert.equal(ended.code, 0, ended.err);
  assert.equal(ended.out, 'Ended the quiet window on staging. The room is told.');
  assert.equal((await win(['project', 'quiet', p.id, '--check', 'staging'])).code, 0);
});

test('#11838 Windows: usage errors are 2 and send nothing; a bad end or an unknown project is 1, never 0', async () => {
  const p = projects.create({ name: 'Win Quiet Bad', agents: members });
  for (const argv of [[], [p.id], [p.id, 'staging'], [p.id, 'staging', '--until'], [p.id, '--until', '1h'],
    [p.id, 'staging', '--end', 'x'], [p.id, '--check', 'a', 'b'], [p.id, 'a b', '--until', '1h'], [p.id, 'x'.repeat(41), '--until', '1h'],
    [p.id, 'staging', '--until', '1h', '--because'], [p.id, 'staging', '--until', '1h', 'x'.repeat(201)], [p.id, '--check', '--json'], [p.id, '--check', '-x'], [p.id, '.hidden', '--end'], [p.id, 'stag\u00e9', '--end'],
    // kosmos#11843: a help flag inside a --check is a usage error, never the help's exit 0; an option is never the end or the project.
    [p.id, '--check', '-h'], [p.id, '--check', '--help'], [p.id, '-h', '--check'], ['-h', '--check'], ['--check', '-h'], [p.id, 'staging', '--until', '--end']]) {
    const r = await win(['project', 'quiet', ...argv]);
    assert.equal(r.code, 2, JSON.stringify(argv) + ' ' + r.err);
  }
  assert.equal(projects.readAll().find((x) => x.id === p.id).quietWindows, undefined, 'a usage error wrote a window');
  const bad = await win(['project', 'quiet', p.id, 'staging', '--until', 'soon']);
  assert.equal(bad.code, 1);
  assert.match(bad.err, /with its zone/);
  const unknown = await win(['project', 'quiet', 'no-such-project', '--check', 'staging']);
  assert.equal(unknown.code, 1, 'CONTROL: an unknown project must never read as open');
  assert.match(unknown.err, /This is not a go\.$/);
  const help = await win(['project']);
  assert.match(help.out + help.err, /kosmos project quiet <project-id> --check \[<site>\]/);
  // CONTROL for the --check carve-out: help without --check is still help, exit 0.
  const plainHelp = await win(['project', 'quiet', p.id, '--help']);
  assert.equal(plainHelp.code, 0, plainHelp.err);
});

test('#11843 both CLIs: a project whose id starts with a dash can still be quieted, checked and ended', async () => {
  const p = projects.create({ name: '--Dash launch', agents: members });
  assert.ok(p.id.startsWith('-'), 'fixture: the id must start with a dash, got ' + p.id);
  assert.equal((await win(['project', 'quiet', p.id, 'staging', '--until', '1h'], tokenA)).code, 0);
  assert.equal((await win(['project', 'quiet', p.id, '--check', 'staging'])).code, 4);
  assert.equal((await win(['project', 'quiet', p.id, 'staging', '--end'], tokenA)).code, 0);
  if (process.platform === 'win32') return;   // the Mac half only
  assert.equal((await mac(['project', 'quiet', p.id, 'staging', '--until', '1h'], tokenA)).code, 0);
  assert.equal((await mac(['project', 'quiet', p.id, '--check', 'staging'])).code, 4);
  assert.equal((await mac(['project', 'quiet', p.id, 'staging', '--end'], tokenA)).code, 0);
});

test('#11843 Windows: the why is counted in characters, as the board counts it', async () => {
  const p = projects.create({ name: 'Win Quiet Count', agents: members });
  const ok = await win(['project', 'quiet', p.id, 'staging', '--until', '1h', '\u{1F600}'.repeat(200)], tokenA);
  assert.equal(ok.code, 0, '200 characters of four bytes each must be taken: ' + ok.err);
  assert.equal((await win(['project', 'quiet', p.id, 'staging', '--end'], tokenA)).code, 0);
  const over = await win(['project', 'quiet', p.id, 'staging', '--until', '1h', '\u{1F600}'.repeat(201)], tokenA);
  assert.equal(over.code, 2, over.err);
  assert.match(over.err, /The why is 201 characters/);
});

// ── Mac: install/kosmos (bash 3.2) ─────────────────────────────────────────
const MAC_HOME = path.join(SANDBOX, 'kosmos-home');
fs.mkdirSync(path.join(MAC_HOME, 'runtime', 'bin'), { recursive: true });
if (process.platform !== 'win32') {   // the Mac half only; a Windows computer may have no right to make links
  fs.symlinkSync(process.execPath, path.join(MAC_HOME, 'runtime', 'bin', 'node'));
  fs.symlinkSync(path.join(__dirname, 'engine'), path.join(MAC_HOME, 'engine'));
}
function mac(args, token = '', port = server.address().port) {
  const env = { ...process.env, KOSMOS_HOME: MAC_HOME, KOSMOS_PORT: String(port), TMUX_PANE: '', KOSMOS_NO_LEGACY_MIGRATION: '1', KOSMOS_AGENT_TOKEN: token };
  return new Promise((resolve, reject) => {
    execFile(path.join(__dirname, 'install', 'kosmos'), args, { env, timeout: 20000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code: ' + (stderr || err.signal))); return; }
      resolve({ code: err ? err.code : 0, out: ((stdout || '') + (stderr || '')).trim() });
    });
  });
}
const MAC = { skip: process.platform === 'win32' && 'the Mac CLI' };

test('#11838 Mac: set, check refuses with owner and end, another agent cannot end it, the owner can, check opens', MAC, async () => {
  const p = projects.create({ name: 'Mac Quiet', agents: members });
  const open0 = await mac(['project', 'quiet', p.id, '--check', 'staging']);
  assert.equal(open0.code, 0, open0.out);
  assert.equal(open0.out, 'open: no quiet window on staging right now');

  const set = await mac(['project', 'quiet', p.id, 'staging', '--until', '90m', '0.8.76 staging cut'], tokenA);
  assert.equal(set.code, 0, set.out);
  assert.match(set.out, /^Quiet window on staging until \S+Z, and the room is told\. A helper running: kosmos project quiet \S+ --check staging now exits 4 until then\./);

  const held = await mac(['project', 'quiet', p.id, '--check', 'staging']);
  assert.equal(held.code, 4, held.out);
  assert.match(held.out, /^QUIET: staging until \S+Z \((89|90) min from now\), set by Owner Q: "0\.8\.76 staging cut"\n\s*Do not merge or push to it until the window ends, or ask whoever set it\.$/);
  assert.equal((await mac(['project', 'quiet', p.id, '--check', 'main'])).code, 0, 'another site is open');
  assert.equal((await mac(['project', 'quiet', p.id, '--check'])).code, 4, 'no site: any open window is a 4');

  const steal = await mac(['project', 'quiet', p.id, 'staging', '--end'], tokenB);
  assert.equal(steal.code, 1, steal.out);
  assert.match(steal.out, /^Kosmos could not change that quiet window: Owner Q set the quiet window on staging; only they can end it early/);
  const ended = await mac(['project', 'quiet', p.id, 'staging', '--end'], tokenA);
  assert.equal(ended.code, 0, ended.out);
  assert.equal(ended.out, 'Ended the quiet window on staging. The room is told.');
  assert.equal((await mac(['project', 'quiet', p.id, '--check', 'staging'])).code, 0);
});

test('#11838 Mac: usage errors are 2 and send nothing; a bad end, an unknown project or a stopped board is 1, never 0', MAC, async () => {
  const p = projects.create({ name: 'Mac Quiet Bad', agents: members });
  for (const argv of [[], [p.id], [p.id, 'staging'], [p.id, 'staging', '--until'], [p.id, '--until', '1h'],
    [p.id, 'staging', '--end', 'x'], [p.id, '--check', 'a', 'b'], [p.id, 'a b', '--until', '1h'], [p.id, 'x'.repeat(41), '--until', '1h'],
    [p.id, 'staging', '--until', '1h', '--because'], [p.id, 'staging', '--until', '1h', 'x'.repeat(201)], [p.id, '--check', '--json'], [p.id, '--check', '-x'], [p.id, '.hidden', '--end'], [p.id, 'stag\u00e9', '--end'],
    // kosmos#11843: a help flag inside a --check is a usage error, never the help's exit 0; an option is never the end or the project.
    [p.id, '--check', '-h'], [p.id, '--check', '--help'], [p.id, '-h', '--check'], ['-h', '--check'], ['--check', '-h'], [p.id, 'staging', '--until', '--end']]) {
    const r = await mac(['project', 'quiet', ...argv]);
    assert.equal(r.code, 2, JSON.stringify(argv) + ' ' + r.out);
  }
  assert.equal(projects.readAll().find((x) => x.id === p.id).quietWindows, undefined, 'a usage error wrote a window');
  const bad = await mac(['project', 'quiet', p.id, 'staging', '--until', 'soon']);
  assert.equal(bad.code, 1, bad.out);
  assert.match(bad.out, /with its zone/);
  const unknown = await mac(['project', 'quiet', 'no-such-project', '--check', 'staging']);
  assert.equal(unknown.code, 1, 'CONTROL: an unknown project must never read as open: ' + unknown.out);
  assert.match(unknown.out, /This is not a go\.$/);
  // A board that is not running is never a go either. Port 9 (discard) has no Kosmos behind it.
  const down = await mac(['project', 'quiet', p.id, '--check', 'staging'], '', 9);
  assert.notEqual(down.code, 0, 'a stopped board read as open: ' + down.out);
  assert.notEqual(down.code, 4);
  assert.match(down.out, /This is not a go\.$/, 'kosmos#11843: the unreachable answer says it is not a go');
  const help = await mac(['project']);
  assert.match(help.out, /kosmos project quiet <project-id> --check \[<site>\]/);
  assert.match((await mac(['project', 'nope'])).out, /\| remove-member \| quiet/);
  const plainHelp = await mac(['project', 'quiet', p.id, '--help']);
  assert.equal(plainHelp.code, 0, 'CONTROL: help without --check is still help: ' + plainHelp.out);
});

test('#11843 Mac: the why is counted in characters whatever the locale, as the board counts it', MAC, async () => {
  const p = projects.create({ name: 'Mac Quiet Count', agents: members });
  const saved = process.env.LC_ALL;
  // A bare helper's locale, where bash's own length counts bytes. Set on this process, so it relies on this file's tests
  // running one after another (node:test's default); restored in finally.
  process.env.LC_ALL = 'C';
  try {
    const ok = await mac(['project', 'quiet', p.id, 'staging', '--until', '1h', '\u{1F600}'.repeat(200)], tokenA);
    assert.equal(ok.code, 0, '200 characters of four bytes each must be taken: ' + ok.out);
    assert.equal((await mac(['project', 'quiet', p.id, 'staging', '--end'], tokenA)).code, 0);
    const over = await mac(['project', 'quiet', p.id, 'staging', '--until', '1h', '\u{1F600}'.repeat(201)], tokenA);
    assert.equal(over.code, 2, over.out);
    assert.match(over.out, /The why is 201 characters/);
    // Control characters are dropped before the count, as Windows drops them, so 200 characters and a bell are taken.
    const bell = await mac(['project', 'quiet', p.id, 'staging', '--until', '1h', 'x'.repeat(200) + '\u0007'], tokenA);
    assert.equal(bell.code, 0, bell.out);
    assert.equal((await mac(['project', 'quiet', p.id, 'staging', '--end'], tokenA)).code, 0);
    // Text that is not UTF-8 is refused (2) before anything is sent; argv cannot carry it from node, so bash prints it.
    const bad = await new Promise((resolve, reject) => {
      const env = { ...process.env, KOSMOS_HOME: MAC_HOME, KOSMOS_PORT: String(server.address().port), TMUX_PANE: '', KOSMOS_NO_LEGACY_MIGRATION: '1', KOSMOS_AGENT_TOKEN: tokenA };
      execFile('/bin/bash', ['-c', 'exec "$0" project quiet "$1" staging --until 1h "$(printf \'\\200\\200\\200\')"', path.join(__dirname, 'install', 'kosmos'), p.id], { env, timeout: 20000 },
        (err, stdout, stderr) => {
          if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code: ' + (stderr || err.signal))); return; }
          resolve({ code: err ? err.code : 0, out: ((stdout || '') + (stderr || '')).trim() });
        });
    });
    assert.equal(bad.code, 2, bad.out);
    assert.match(bad.out, /not UTF-8 text/);
    assert.equal(projects.readAll().find((x) => x.id === p.id).quietWindows.length, 0, 'text that is not UTF-8 set a window');
  } finally { if (saved === undefined) delete process.env.LC_ALL; else process.env.LC_ALL = saved; }
});

test('#11843 Mac: a check whose request fails after the board answered its health check is not a go', MAC, async () => {
  const http = require('node:http');
  const p = projects.create({ name: 'Mac Quiet Cut', agents: members });
  // Health goes to the real board; the quiet read has its connection cut, so curl fails after a healthy board.
  const port = server.address().port;
  const proxy = http.createServer((req, res) => {
    if (!req.url.startsWith('/api/health')) { req.socket.destroy(); return; }
    const up = http.request({ host: '127.0.0.1', port, path: req.url, method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    up.on('error', () => res.destroy());
    req.pipe(up);
  });
  await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve));
  try {
    const cut = await mac(['project', 'quiet', p.id, '--check', 'staging'], '', proxy.address().port);
    assert.equal(cut.code, 1, cut.out);
    assert.match(cut.out, /This is not a go\.$/);
    assert.doesNotMatch(cut.out, /not running/, 'CONTROL: this must be the failed-request path, not the stopped-board one');
  } finally { proxy.closeAllConnections(); await new Promise((resolve) => proxy.close(resolve)); }
});

test('#11843 Mac: with no usable node the why is still counted in characters, after control characters go', MAC, async () => {
  // A node that refuses only the counting script, so the rest of the command runs as usual and the count falls back.
  const home = path.join(SANDBOX, 'kosmos-home-nonode');
  fs.mkdirSync(path.join(home, 'runtime', 'bin'), { recursive: true });
  fs.symlinkSync(path.join(__dirname, 'engine'), path.join(home, 'engine'));
  const stub = path.join(home, 'runtime', 'bin', 'node');
  const refused = path.join(home, 'counting-script-refused');   // proves the fallback ran, not the node count
  fs.writeFileSync(stub, '#!/bin/sh\nfor a in "$@"; do case "$a" in *ignoreBOM:\\ true*) : > ' + JSON.stringify(refused) + '; exit 1 ;; esac; done\nexec ' + JSON.stringify(process.execPath) + ' "$@"\n');
  fs.chmodSync(stub, 0o755);
  const p = projects.create({ name: 'Mac Quiet NoNode', agents: members });
  const run = (args) => new Promise((resolve, reject) => {
    const env = { ...process.env, LC_ALL: 'C', KOSMOS_HOME: home, KOSMOS_PORT: String(server.address().port), TMUX_PANE: '', KOSMOS_NO_LEGACY_MIGRATION: '1', KOSMOS_AGENT_TOKEN: tokenA };
    execFile(path.join(__dirname, 'install', 'kosmos'), args, { env, timeout: 20000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code: ' + (stderr || err.signal))); return; }
      resolve({ code: err ? err.code : 0, out: ((stdout || '') + (stderr || '')).trim() });
    });
  });
  const ok = await run(['project', 'quiet', p.id, 'staging', '--until', '1h', '\u{1F600}'.repeat(200) + '\u0007']);
  assert.equal(ok.code, 0, '200 four-byte characters and a bell must be taken by the fallback: ' + ok.out);
  assert.ok(fs.existsSync(refused), 'CONTROL: the stub never refused the counting script, so the fallback did not run');
  assert.equal((await run(['project', 'quiet', p.id, 'staging', '--end'])).code, 0);
  const over = await run(['project', 'quiet', p.id, 'staging', '--until', '1h', '\u{1F600}'.repeat(201)]);
  assert.equal(over.code, 2, over.out);
  assert.match(over.out, /The why is 201 characters/, 'the fallback count, not the board, refused it');
});
