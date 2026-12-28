'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11825 item 1: after a Windows restart the person checked five things by hand. GET /api/board/after-restart
 * answers four of them in one read, and `kosmos after-restart` prints it on both CLIs in the same words; --check adds
 * the fifth (every agent answers), which costs each agent a turn.
 *
 * Runs the REAL server as a child process on this computer (so tasks reads "none on this computer"), and the REAL Mac
 * CLI against it, as server.startcheck-8865; the Windows CLI reads the same answer. The Windows task words are tested
 * in engine/afterrestart-11825.test.js, through win32board's runner seam.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFile, execFileSync } = require('node:child_process');
const store = require('./engine/store');
const { stopBoard } = require('./test-support/board-child');
const cli = require('./tools/windows/kosmos-cli');
const { localStamp } = require('./engine/afterrestart');

const REPO = __dirname;
const NO_MAC_CLI = process.platform === 'win32' ? 'the Mac CLI is a bash script' : false;

function sandbox({ damaged, agents, logUnreadable }) {
  const sb = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-afterrestart-11825-'));
  const root = path.join(sb, 'data', store.APP);
  fs.mkdirSync(path.join(root, 'profiles'), { recursive: true });
  fs.mkdirSync(path.join(sb, 'workers'), { recursive: true });
  fs.writeFileSync(path.join(sb, 'panes.txt'), '');
  fs.writeFileSync(path.join(root, 'settings.json'), JSON.stringify({}));
  fs.writeFileSync(path.join(root, 'messages.jsonl'), [
    { kind: 'message', id: 'm1', from: 'ana', to: 'bo', text: 'the words of it', at: '2026-12-24T10:00:00.000Z', state: 'placed' },
    { kind: 'message', id: 'm2', from: 'bo', to: 'ana', text: 'maybe', at: '2026-12-24T11:00:00.000Z', state: 'unconfirmed' },
  ].map((r) => JSON.stringify(r)).join('\n') + '\n', { mode: 0o600 });
  /* projects.json, not removed.json: an unreadable removed.json also makes the agents part unknown (register.survey
     refuses then), which is right but would test two things at once. */
  /* A directory in the message log's place: messages.record() answers ok:false, so the delivered part is unread. */
  if (logUnreadable) { fs.rmSync(path.join(root, 'messages.jsonl')); fs.mkdirSync(path.join(root, 'messages.jsonl')); }
  if (damaged) fs.writeFileSync(path.join(root, 'projects.json'), Buffer.alloc(64));   // all NUL, as a crash leaves it, no copy
  /* Two agents with a profile and a folder and no login job: ana has run here (a liveness record), bo never has, so
     register.survey() lists only ana as not coming back after a restart (#6714). */
  if (agents) {
    fs.mkdirSync(path.join(root, 'liveness'), { recursive: true });
    for (const name of ['ana', 'bo']) {
      fs.writeFileSync(path.join(root, 'profiles', name + '.json'), JSON.stringify({ name }));
      fs.mkdirSync(path.join(sb, 'workers', name), { recursive: true });
    }
    fs.writeFileSync(path.join(root, 'liveness', 'ana.json'), JSON.stringify({ at: '2026-12-24T09:00:00.000Z' }));
  }
  return sb;
}

async function withBoard(sb, ask) {
  const child = spawn(process.execPath, [path.join(REPO, 'server.js')], {
    env: {
      ...process.env,
      PORT: '0',
      AGENT_WORKFORCE_DATA: path.join(sb, 'data'),
      AGENT_WORKFORCE_WORKERS: path.join(sb, 'workers'),
      AGENT_WORKFORCE_LAUNCH: path.join(sb, 'launch'),
      AGENT_WORKFORCE_PROJECTS: path.join(sb, 'projects'),
      AGENT_WORKFORCE_TMUX_BIN: path.join(REPO, 'test-support', 'fake-tmux.sh'),
      AGENT_WORKFORCE_FAKE_PANES: path.join(sb, 'panes.txt'),
      AGENT_WORKFORCE_DRY_RUN: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  let err = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { err += d; });
  try {
    const url = await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('the board did not start in 60 s:\n' + out + '\n' + err)), 60000);
      const look = () => {
        const m = /Kosmos on (http:\/\/[^\s]+)/.exec(out);
        if (m) { clearTimeout(t); resolve(m[1].replace(/\/$/, '')); }
      };
      child.stdout.on('data', look);
      child.on('exit', () => { clearTimeout(t); reject(new Error('the board exited before it started:\n' + out + '\n' + err)); });
    });
    return await ask(url);
  } finally {
    await stopBoard(child);
  }
}

function macCli(sb, url, args) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-afterrestart-11825-home-'));
  fs.mkdirSync(path.join(home, 'runtime', 'bin'), { recursive: true });
  fs.mkdirSync(path.join(home, 'app'), { recursive: true });
  fs.symlinkSync(process.execPath, path.join(home, 'runtime', 'bin', 'node'));
  fs.symlinkSync(path.join(REPO, 'engine'), path.join(home, 'app', 'engine'));
  const port = new URL(url).port;
  return new Promise((resolve, reject) => {
    const env = { ...process.env, KOSMOS_HOME: home, AGENT_WORKFORCE_DATA: path.join(sb, 'data'), KOSMOS_PORT: port,
      KOSMOS_AGENT_TOKEN: '', TMUX: '', TMUX_PANE: '' };
    execFile('bash', [path.join(REPO, 'install', 'kosmos'), 'after-restart', ...(args || [])], { env, timeout: 30000 }, (e, stdout, stderr) => {
      fs.rmSync(home, { recursive: true, force: true });
      if (e && typeof e.code !== 'number') { reject(new Error('the CLI gave no exit code (' + (e.signal || e.code) + ')')); return; }
      resolve({ code: e ? e.code : 0, both: `${stdout}${stderr}` });
    });
  });
}

/* The Windows CLI's verb, given the board's own answer. `check`, when given, answers the agent check's two routes. */
async function windowsCli(answer, args, check) {
  const out = [];
  const err = [];
  const asked = [];
  const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  const code = await cli.main(['after-restart', ...(args || [])], { env: {}, out: (s) => out.push(s), err: (s) => err.push(s), sleep: async () => {},
    fetch: async (u) => {
      asked.push(String(u));
      if (/\/api\/board\/after-restart$/.test(String(u))) return json(answer);
      if (check && /\/api\/agents\/check$/.test(String(u))) return json({ ok: true, id: 'c1', asked: check.length });
      if (check && /\/api\/agents\/check\/status$/.test(String(u))) return json({ ok: true, id: 'c1', done: true, agents: check, stopped: [] });
      throw new Error('unexpected request ' + u);
    } });
  return { code, both: out.concat(err).join('\n'), asked };
}

test('kosmos#11825: after a start that found a damaged file, with an agent that will not come back, the route and both CLIs say it in the same words, and exit 1', { skip: NO_MAC_CLI }, async () => {
  const sb = sandbox({ damaged: true, agents: true });
  try {
    const got = await withBoard(sb, async (url) => {
      const res = await fetch(url + '/api/board/after-restart');
      return { status: res.status, body: await res.json(), mac: await macCli(sb, url) };
    });
    assert.equal(got.status, 200);
    const b = got.body;
    assert.equal(typeof b.version, 'string');
    assert.deepEqual(b.tasks, { windows: false });
    assert.deepEqual(b.agents, { known: true, on: [], off: [], missing: ['ana'], noFolder: [], unknown: [], notRead: 0, hiddenNotRead: 0, switchesUnread: false, switchesPartial: false, switchNotRead: [] }, 'bo never ran here, so survey does not list it');
    assert.equal(b.store.ran, true, JSON.stringify(b.store));
    assert.equal(b.store.damaged, 1);
    const at = localStamp('2026-12-24T10:00:00.000Z');
    assert.deepEqual(b.delivered, { known: true, last: { id: 'm1', from: 'ana', to: 'bo', at: '2026-12-24T10:00:00.000Z', kept: false, fromShown: 'ana', toShown: 'bo', atLocal: at } });
    assert.ok(!JSON.stringify(b).includes('the words of it'), 'a message text reached the answer');

    assert.equal(got.mac.code, 1, got.mac.both);
    assert.match(got.mac.both, /^Kosmos \S+ is running and answered\.$/m);
    assert.match(got.mac.both, /^Scheduled tasks: none on this computer; Kosmos uses them only on Windows\.$/m);
    assert.match(got.mac.both, /found 1 damaged\./);
    assert.match(got.mac.both, /^Will not come back by themselves after a restart \(no job starts them\): ana\.$/m);
    assert.ok(got.mac.both.includes('\nThe last message Kosmos delivered from one agent to another: from ana to bo at ' + at + '.\n'), got.mac.both);
    assert.match(got.mac.both, /^To see that every agent answers, an agent runs kosmos after-restart --check from its own session/m);
    assert.ok(!got.mac.both.includes(sb), 'a path reached what the agent reads');

    const win = await windowsCli(b);
    assert.equal(win.code, 1, win.both);
    assert.equal(win.both, got.mac.both.trim(), 'the two CLIs do not print the same words');
  } finally {
    fs.rmSync(sb, { recursive: true, force: true });
  }
});

test('kosmos#11825: CONTROL, after a clean start both CLIs exit 0', { skip: NO_MAC_CLI }, async () => {
  const sb = sandbox({ damaged: false });
  try {
    const got = await withBoard(sb, async (url) => {
      const res = await fetch(url + '/api/board/after-restart');
      return { body: await res.json(), mac: await macCli(sb, url) };
    });
    assert.equal(got.body.store.damaged, 0, JSON.stringify(got.body.store));
    assert.deepEqual(got.body.agents, { known: true, on: [], off: [], missing: [], noFolder: [], unknown: [], notRead: 0, hiddenNotRead: 0, switchesUnread: false, switchesPartial: false, switchNotRead: [] });
    assert.match(got.mac.both, /^No agent starts on its own on this computer\.$/m);
    assert.equal(got.mac.code, 0, got.mac.both);
    assert.match(got.mac.both, /: none is damaged\./);
    const win = await windowsCli(got.body);
    assert.equal(win.code, 0, win.both);
    assert.equal(win.both, got.mac.both.trim());
  } finally {
    fs.rmSync(sb, { recursive: true, force: true });
  }
});

test('kosmos#11825: a malformed call is refused before anything is read, on both CLIs', { skip: NO_MAC_CLI }, async () => {
  for (const args of [['extra'], ['--check', 'extra'], ['--check', '--wait'], ['--check', '--wait='], ['--check', '--wait', '5'], ['--check', '--wait=abc'], ['--check', '--wait', '601'], ['--check', '--wait', '99999'], ['--check', '--wait', '']]) {
    const win = await windowsCli({}, args);
    assert.equal(win.code, 2, args.join(' ') + ': ' + win.both);
    assert.deepEqual(win.asked, [], args.join(' ') + ' read the board');
    assert.match(win.both, /^Usage: kosmos after-restart /);
    const mac = await macCli(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-afterrestart-11825-nb-')), 'http://127.0.0.1:9', args);
    assert.equal(mac.code, 2, args.join(' ') + ': ' + mac.both);
    assert.match(mac.both, /^\s*Usage: kosmos after-restart /);
  }
  // CONTROL: --help prints the usage and exits 0 without a board
  const help = await windowsCli({}, ['--help']);
  assert.equal(help.code, 0);
  assert.deepEqual(help.asked, []);
});

test('kosmos#11825: --check runs the agent check after the read, and the worse code is the answer', async () => {
  const clean = { version: '0.8.75', tasks: { windows: false }, agents: { known: true, on: ['Ana'], off: [], missing: [], unknown: [], notRead: 0, switchesUnread: false, switchesPartial: false },
    store: { ran: true, checked: true, looked: 2, damaged: 0, unread: 0, files: [] }, delivered: { known: true, last: null } };
  const wrong = Object.assign({}, clean, { agents: { known: true, on: [], off: [], missing: ['Ana'], unknown: [], notRead: 0, switchesUnread: false, switchesPartial: false } });
  const answered = [{ name: 'ana', session: 'ana', kind: 'answered', secs: 4, words: 'answered' }];
  const silent = [{ name: 'ana', session: 'ana', kind: 'waiting', words: 'has the message and has not finished its turn' }];
  const unsure = [{ name: 'ana', session: 'ana', kind: 'waiting', unsure: true, words: 'cannot tell: its turns are not reported to Kosmos' }];

  const ok = await windowsCli(clean, ['--check'], answered);
  assert.equal(ok.code, 0, ok.both);
  assert.ok(ok.asked.some((u) => /\/api\/agents\/check$/.test(u)), 'the check was not started');
  assert.match(ok.both, /^Answered:$/m);
  assert.doesNotMatch(ok.both, /kosmos after-restart --check from its own session/, 'the hint was printed though the check ran');
  assert.equal((await windowsCli(wrong, ['--check'], answered)).code, 1, 'a wrong read is 1 though everyone answered');
  assert.equal((await windowsCli(clean, ['--check'], silent)).code, 1, 'an unanswered agent is 1');
  assert.equal((await windowsCli(clean, ['--check'], unsure)).code, 4);
  assert.equal((await windowsCli(wrong, ['--check'], unsure)).code, 1, '1 wins over 4');
  // an agent check that ends with a code it never gives is not "fine"
  const odd = await cli.main(['after-restart', '--check'], { env: {}, out: () => {}, err: () => {}, sleep: async () => {},
    fetch: async (u) => { if (/after-restart$/.test(String(u))) return new Response(JSON.stringify(clean), { status: 200, headers: { 'content-type': 'application/json' } }); throw new Error('the check broke'); } });
  assert.notEqual(odd, 0, 'a broken agent check read as fine');
  // CONTROL for the refusals above: a number the agent check takes is read and asked
  const goodWait = await windowsCli(clean, ['--check', '--wait', '10'], answered);
  assert.equal(goodWait.code, 0, goodWait.both);
  assert.ok(goodWait.asked.some((u) => /\/api\/agents\/check$/.test(u)));
  // a check that may have started (3) does not hide a wrong read, and is the answer for a clean one
  const maybe = async (answer) => cli.main(['after-restart', '--check'], { env: {}, out: () => {}, err: () => {}, sleep: async () => {},
    fetch: async (u) => {
      if (/after-restart$/.test(String(u))) return new Response(JSON.stringify(answer), { status: 200, headers: { 'content-type': 'application/json' } });
      const e = new Error('slow'); e.name = 'TimeoutError'; throw e;
    } });
  assert.equal(await maybe(clean), 3, 'CONTROL: the fake really gives the check\'s 3');
  assert.equal(await maybe(wrong), 1, 'a wrong read is 1 whatever the check says');
  // CONTROL: without --check the agent check is never started
  const plain = await windowsCli(clean, [], answered);
  assert.equal(plain.code, 0);
  assert.deepEqual(plain.asked.filter((u) => /\/api\/agents\//.test(u)), []);
});

test('kosmos#11825: on the Mac CLI, --check runs kosmos agent check after the read (here it cannot start one, so 1)', { skip: NO_MAC_CLI }, async () => {
  const sb = sandbox({ damaged: false });
  try {
    const got = await withBoard(sb, async (url) => ({ plain: await macCli(sb, url), check: await macCli(sb, url, ['--check']) }));
    assert.equal(got.plain.code, 0, got.plain.both);
    assert.match(got.check.both, /: none is damaged\./, 'the read was not printed first');
    assert.doesNotMatch(got.check.both, /kosmos after-restart --check from its own session/);
    // From a plain shell the agent check refuses (it needs an asking agent), in its own words, after the read
    const at = got.check.both.indexOf('Kosmos did not start the check: we cannot tell which agent is sending this.');
    assert.ok(at > got.check.both.indexOf('none is damaged'), got.check.both);
    assert.equal(got.check.code, 1, got.check.both);
  } finally {
    fs.rmSync(sb, { recursive: true, force: true });
  }
});

test('kosmos#11825: a part the board could not read gives 4 through the Mac CLI too (its reader exits 44)', { skip: NO_MAC_CLI }, async () => {
  const sb = sandbox({ logUnreadable: true });
  try {
    const got = await withBoard(sb, async (url) => ({ mac: await macCli(sb, url) }));
    assert.match(got.mac.both, /^Kosmos could not read its message record, so it cannot say which message it delivered last\.$/m, got.mac.both);
    assert.equal(got.mac.code, 4, got.mac.both);
  } finally {
    fs.rmSync(sb, { recursive: true, force: true });
  }
});

test('kosmos#11825: the Mac CLI combines the read and the agent check by the same rule as the Windows CLI', { skip: NO_MAC_CLI }, () => {
  const { combineCodes } = require('./engine/afterrestartwords');
  const pairs = [];
  for (const read of [0, 1, 4]) for (const check of [0, 1, 2, 3, 4, 130]) pairs.push([read, check]);
  const script = pairs.map(([r, c]) => `_after_restart_code ${r} ${c}`).join('; ');
  const out = execFileSync('/bin/bash', ['-c', `source "${path.join(REPO, 'install', 'kosmos')}"; ${script}`],
    { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME, KOSMOS_PORT: '1' } }).trim().split('\n');
  assert.equal(out.length, pairs.length, out.join(' '));
  pairs.forEach(([r, c], i) => assert.equal(Number(out[i]), combineCodes(r, c), 'read ' + r + ', check ' + c));
  // and the rule itself, so the two cannot agree on a wrong one
  assert.deepEqual(pairs.map(([r, c]) => combineCodes(r, c)), [0, 1, 2, 3, 4, 1, 1, 1, 1, 1, 1, 1, 4, 1, 2, 3, 4, 1]);
});
