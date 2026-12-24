'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11805 item 2: both CLIs against a real board on a sandbox: `kosmos task close ... --note "<evidence>"` closes
 * the task and records the note as a task message in one request, and refuses what would drop the note.
 *
 * ⚠️ SANDBOX EVERY ROOT BEFORE ANY REQUIRE (HOME included).
 *
 *   node --test cli.task-closenote-11805.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-task11805-cli-'));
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
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const { start, server, setTaskMsgCapForTests } = require('./server');
const projects = require('./engine/projects');
const tasks = require('./engine/tasks');
const taskchat = require('./engine/taskchat');
const sendertoken = require('./engine/sendertoken');
const fleet = require('./test-support/fleet');
const cli = require('./tools/windows/kosmos-cli');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');

let base;
let pid;
test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  pid = projects.create({ name: 'Notes' }).id;
  projects.mutate(pid, (p) => ({ ...p, agents: ['mara'] }));
});
test.after(() => {
  try { server.close(); } catch { /* already down */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

const newTask = (sentence) => tasks.create(pid, { sentence, who: 'mara' }).number;

async function win(argv) {
  const out = []; const err = [];
  const code = await cli.main(argv, {
    env: {}, url: base,
    hook: { resolveUrl: () => base, readBoardToken: () => null, agentToken: () => null },
    out: (s) => out.push(s), err: (s) => err.push(s),
  });
  return { code, out: out.join('\n'), err: err.join('\n') };
}
const MAC_HOME = path.join(SANDBOX, 'kosmos-home');
fs.mkdirSync(path.join(MAC_HOME, 'runtime', 'bin'), { recursive: true });
fs.symlinkSync(process.execPath, path.join(MAC_HOME, 'runtime', 'bin', 'node'));
fs.mkdirSync(path.join(MAC_HOME, 'app'), { recursive: true });
fs.symlinkSync(path.join(__dirname, 'engine'), path.join(MAC_HOME, 'app', 'engine'));   // the installed layout's engine/tasklist.js, as #8202's test
function mac(args, port = server.address().port) {
  const env = { ...process.env, KOSMOS_HOME: MAC_HOME, KOSMOS_PORT: String(port), TMUX_PANE: '', KOSMOS_NO_LEGACY_MIGRATION: '1', KOSMOS_AGENT_TOKEN: '' };
  return new Promise((resolve, reject) => {
    execFile(path.join(__dirname, 'install', 'kosmos'), args, { env, timeout: 20000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code: ' + (stderr || err.signal))); return; }
      resolve({ code: err ? err.code : 0, out: (stdout || '') + (stderr || '') });
    });
  });
}

const saidOf = (n) => taskchat.read(pid, n).filter((e) => e.kind === 'said').map((e) => e.text);
const closed = (n) => tasks.progressOf(tasks.byNumber(projects.get(pid), n)).closed;

for (const [name, run] of [['mac', mac], ['windows', win]]) {
  const skip = name === 'mac' ? { skip: SKIP_POSIX_SHELL } : {};
  test(`#11805 ${name}: --note closes the task and records the note as a task message`, skip, async () => {
    const n = newTask(`Ship the ${name} guide`);
    const r = await run(['task', 'close', pid, String(n), '--note', 'Served in 0.8.74; read back from the site']);
    assert.equal(r.code, 0, r.out + r.err);
    assert.ok(closed(n), 'the task did not close');
    assert.deepEqual(saidOf(n), ['Served in 0.8.74; read back from the site']);
    assert.match(r.out + (r.err || ''), /Its note is kept in the task's history \(kosmos task show /);
  });

  test(`#11805 ${name}: --note goes with --not-run and with --replaced-by`, skip, async () => {
    const a = newTask(`Withdrawn ${name}`);
    const r1 = await run(['task', 'close', pid, String(a), '--not-run', '--note', 'Withdrawn: the card was a duplicate']);
    assert.equal(r1.code, 0, r1.out + r1.err);
    assert.deepEqual(saidOf(a), ['Withdrawn: the card was a duplicate']);
    const keep = newTask(`Keeper ${name}`);
    const b = newTask(`Replaced ${name}`);
    const r2 = await run(['task', 'close', pid, String(b), '--replaced-by', String(keep), '--note', 'Covered by the keeper']);
    assert.equal(r2.code, 0, r2.out + r2.err);
    assert.equal(tasks.byNumber(projects.get(pid), b).replacedBy, keep);
    assert.deepEqual(saidOf(b), ['Covered by the keeper']);
  });

  test(`#11805 ${name}: a note on an already-closed task is not recorded, and the exit says so`, skip, async () => {
    const n = newTask(`Closed before ${name}`);
    tasks.close(pid, n);
    const r = await run(['task', 'close', pid, String(n), '--note', 'late evidence']);
    assert.equal(r.code, 1, r.out + r.err);
    assert.deepEqual(saidOf(n), []);
    assert.match(r.out + (r.err || ''), /The note was not recorded: the task was closed already/);
  });

  test(`#11805 ${name}: refused before anything is sent: two tasks, no text, given twice`, skip, async () => {
    const a = newTask(`Two a ${name}`);
    const b = newTask(`Two b ${name}`);
    const two = await run(['task', 'close', pid, String(a), String(b), '--note', 'x']);
    assert.equal(two.code, 2, two.out + two.err);
    assert.match(two.out + (two.err || ''), /--note goes with one task/);
    const none = await run(['task', 'close', pid, String(a), '--note']);
    assert.equal(none.code, 2);
    assert.match(none.out + (none.err || ''), /--note needs the evidence after it/);
    const twice = await run(['task', 'close', pid, String(a), '--note', 'x', '--note', 'y']);
    assert.equal(twice.code, 2);
    assert.match(twice.out + (twice.err || ''), /Give --note once/);
    assert.ok(!closed(a) && !closed(b), 'a refused line closed a task');
    assert.deepEqual(saidOf(a), []);
  });

  test(`#11805 ${name}: a note over a message's limit is refused before sending and nothing closes`, skip, async () => {
    const n = newTask(`Too long ${name}`);
    const r = await run(['task', 'close', pid, String(n), '--note', 'y'.repeat(tasks.MESSAGE_MAX + 1)]);
    // Windows counts exactly before sending; the Mac leaves the exact limit to the board, which refuses before closing.
    assert.equal(r.code, name === 'windows' ? 2 : 1, r.out + r.err);
    assert.match(r.out + (r.err || ''), /keep the note to 2000 characters or fewer; this one was 2001/i);
    assert.ok(!closed(n));
    assert.deepEqual(saidOf(n), []);
  });
}

test('#11805: a multi-line note keeps its lines from both CLIs', async (t) => {
  for (const [name, run] of [['mac', mac], ['windows', win]]) {
    if (name === 'mac' && SKIP_POSIX_SHELL) continue;
    const n = newTask(`Lines ${name}`);
    const r = await run(['task', 'close', pid, String(n), '--note', 'PR merged\nserved in 0.8.74']);
    assert.equal(r.code, 0, r.out + (r.err || ''));
    assert.deepEqual(saidOf(n), ['PR merged\nserved in 0.8.74'], name);
  }
});

test('#11805: a blank note, or --note alone, is refused before anything is sent', async () => {
  for (const [name, run] of [['mac', mac], ['windows', win]]) {
    if (name === 'mac' && SKIP_POSIX_SHELL) continue;
    const n = newTask(`Blank ${name}`);
    const blank = await run(['task', 'close', pid, String(n), '--note', '   ']);
    assert.equal(blank.code, 2, name + ': ' + blank.out + (blank.err || ''));
    assert.match(blank.out + (blank.err || ''), /--note needs the evidence after it/);
    assert.ok(!closed(n), name + ': a blank note closed the task');
    const alone = await run(['task', 'close', '--note', 'evidence']);
    assert.equal(alone.code, 2, name + ': ' + alone.out + (alone.err || ''));
    assert.match(alone.out + (alone.err || ''), /Usage: kosmos task close/);
    assert.doesNotMatch(alone.out + (alone.err || ''), /unbound variable/);
  }
});

test('#11805: from the screen, a note on an already-closed task is not recorded again', async () => {
  const n = newTask('Screen re-close');
  const send = () => fetch(`${base}/api/project/${pid}/task/${n}/close`, { method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }, body: JSON.stringify({ note: 'from the screen' }) });
  const first = await (await send()).json();
  assert.equal(first.noteRecorded, true);
  const second = await (await send()).json();
  assert.equal(second.noteRecorded, false);
  assert.match(second.noteWhy, /closed already/);
  assert.deepEqual(saidOf(n), ['from the screen']);
  assert.equal(taskchat.read(pid, n).find((e) => e.kind === 'said').person, true);
});

test('#11805: --with-built and --note together close the built subtask and record the note', async () => {
  for (const [name, run] of [['mac', mac], ['windows', win]]) {
    if (name === 'mac' && SKIP_POSIX_SHELL) continue;
    const top = tasks.create(pid, { sentence: `Round ${name}` }).number;
    const kid = tasks.create(pid, { sentence: `Seat ${name}`, parent: top, who: 'mara' }).number;
    assert.equal(tasks.setBuilt(pid, kid, { by: 'mara' }).ok, true);
    const r = await run(['task', 'close', pid, String(top), '--with-built', '--note', 'Both seats served']);
    assert.equal(r.code, 0, name + ': ' + r.out + (r.err || ''));
    assert.ok(closed(top) && closed(kid), name + ': the round or its built seat stayed open');
    assert.deepEqual(saidOf(top), ['Both seats served'], name);
  }
});

test('#11805: tabs and returns in a note are stored the same from both CLIs (as a task message stores them)', async () => {
  const stored = {};
  for (const [name, run] of [['mac', mac], ['windows', win]]) {
    if (name === 'mac' && SKIP_POSIX_SHELL) continue;
    const n = newTask(`Tabs ${name}`);
    const r = await run(['task', 'close', pid, String(n), '--note', 'a\tb\rc']);
    assert.equal(r.code, 0, name + ': ' + r.out + (r.err || ''));
    stored[name] = saidOf(n);
  }
  // engine/taskchat.js keeps a line break and turns other control characters into spaces.
  assert.deepEqual(stored.windows, ['a b\nc']);
  if (!SKIP_POSIX_SHELL) assert.deepEqual(stored.mac, stored.windows);
});

test('#11805: the route refuses a blank note before anything closes', async () => {
  const n = newTask('Blank route');
  const res = await fetch(`${base}/api/project/${pid}/task/${n}/close`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ note: ' \n\t ' }) });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /the note is empty, so the task was not closed/);
  assert.ok(!closed(n));
});

test('#11805: an agent closing with its token is the note\'s writer; one not on the project closes nothing', async () => {
  const board = fleet.install([fleet.agent('mara', { state: 'idle' }), fleet.agent('zed', { state: 'idle' })]);
  try {
    const mara = sendertoken.mint('mara');
    const zed = sendertoken.mint('zed');
    assert.ok(mara.ok && zed.ok);
    const close = (n, token) => fetch(`${base}/api/project/${pid}/task/${n}/close`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': token }, body: JSON.stringify({ note: 'Checked on the served build' }) });
    const n = newTask('Token close');
    const ok = await close(n, mara.token);
    assert.equal(ok.status, 200, await ok.clone().text());
    assert.equal((await ok.json()).noteRecorded, true);
    const row = taskchat.read(pid, n).filter((e) => e.kind === 'said');
    assert.equal(row.length, 1);
    assert.equal(row[0].by, 'mara');
    assert.notEqual(row[0].person, true);
    const m = newTask('Not a member');
    const no = await close(m, zed.token);
    assert.equal(no.status, 403, await no.clone().text());
    assert.ok(!closed(m));
    assert.deepEqual(saidOf(m), []);
  } finally { board.restore(); }
});

test('#11805: an option given as the note is refused, and a long note is refused before sending', async () => {
  for (const [name, run] of [['mac', mac], ['windows', win]]) {
    if (name === 'mac' && SKIP_POSIX_SHELL) continue;
    const n = newTask(`Option ${name}`);
    const opt = await run(['task', 'close', pid, String(n), '--note', '--not-run']);
    assert.equal(opt.code, 2, name + ': ' + opt.out + (opt.err || ''));
    assert.match(opt.out + (opt.err || ''), /--note needs the evidence after it/);
    const long = await run(['task', 'close', pid, String(n), '--note', 'x'.repeat(10000)]);
    assert.equal(long.code, name === 'windows' ? 2 : 1, name + ': ' + long.out + (long.err || ''));
    assert.match(long.out + (long.err || ''), /keep the note to 2000 characters or fewer; this one was 10000/i);
    if (name === 'mac') {
      const huge = await run(['task', 'close', pid, String(n), '--note', 'x'.repeat(13000)]);
      assert.equal(huge.code, 2, huge.out);
      assert.match(huge.out, /A note can be at most 2000 characters, so nothing was done\./);
    }
    assert.ok(!closed(n), name + ': a refused line closed the task');
    assert.deepEqual(saidOf(n), []);
  }
});

test('#11805: the route answers a 10,000-character note with its limit, not a cut connection', async () => {
  const n = newTask('Long route');
  const res = await fetch(`${base}/api/project/${pid}/task/${n}/close`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ note: 'y'.repeat(10000) }) });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /keep the note to 2000 characters or fewer; this one was 10000/);
  assert.ok(!closed(n));
});

test('#11805: a re-close that records what replaced it records its note too', async () => {
  const keep = newTask('Keeper again');
  const n = newTask('Closed, then replaced');
  tasks.close(pid, n);
  const res = await fetch(`${base}/api/project/${pid}/task/${n}/close`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ replacedBy: keep, note: 'covered by the keeper' }) });
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.equal(tasks.MESSAGE_MAX, 2000, 'both CLIs pre-check 2000: change them with the board limit');
  assert.equal(tasks.byNumber(projects.get(pid), n).replacedBy, keep);
  assert.equal(body.noteRecorded, true, JSON.stringify(body));
  assert.deepEqual(saidOf(n), ['covered by the keeper']);
});

test('#11805 mac: the close line follows the option asked, not words in the note', { skip: SKIP_POSIX_SHELL }, async () => {
  const n = newTask('Unrun before');
  tasks.close(pid, n, { notRun: true });
  const plain = await mac(['task', 'close', pid, String(n), '--note', 'notRun flag checked']);
  assert.doesNotMatch(plain.out, /as not run/, plain.out);
  assert.match(plain.out, new RegExp(`Closed task ${n} on `));
  assert.equal(plain.code, 1, plain.out);   // a re-close that changes nothing keeps no note, and says so
});

test('#11805: a process note counts toward the task message limit, refused before anything closes', async () => {
  setTaskMsgCapForTests(0);
  try {
    const n = newTask('Capped');
    const res = await fetch(`${base}/api/project/${pid}/task/${n}/close`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ note: 'evidence' }) });
    assert.equal(res.status, 429);
    assert.match((await res.json()).error, /switched off.*so the task was not closed/);
    assert.ok(!closed(n));
    // CONTROL: the screen's note is the person's, not limited.
    const s = await fetch(`${base}/api/project/${pid}/task/${n}/close`, { method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }, body: JSON.stringify({ note: 'evidence' }) });
    assert.equal(s.status, 200);
    assert.deepEqual(saidOf(n), ['evidence']);
  } finally { setTaskMsgCapForTests(); }
});

const http = require('node:http');
/* A board older than --note: refusal is its words for an unknown key (refused before closing); null is a board
   older than #6923, which never read the body and closes as done. */
async function olderBoard(refusal) {
  const proxy = http.createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const close = req.method === 'POST' && /\/task\/\d+\/close$/.test(req.url);
      if (close && refusal && /"note"/.test(raw)) { res.writeHead(400, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: refusal })); return; }
      const headers = { ...req.headers }; const drop = close && refusal === null;
      if (drop) { delete headers['content-length']; delete headers['content-type']; }
      const up = http.request({ host: '127.0.0.1', port: server.address().port, path: req.url, method: req.method, headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
      up.on('error', () => { res.statusCode = 502; res.end(); });
      up.end(drop ? '' : raw);
    });
  });
  await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
  return proxy;
}
async function winAt(port, argv) {
  const pbase = 'http://127.0.0.1:' + port;
  const out = []; const err = [];
  const code = await cli.main(argv, { env: {}, url: pbase, hook: { resolveUrl: () => pbase, readBoardToken: () => null, agentToken: () => null }, out: (s) => out.push(s), err: (s) => err.push(s) });
  return { code, out: out.concat(err).join('\n') };
}

for (const refusal of ['a close takes only replacedBy (the number of the task that replaced it), withBuilt, notRun or noLongerNeeded, so the task was not closed', 'we could not read that request, so the task was not closed']) {
  test(`#11805: on a board older than --note both CLIs say so and nothing closes (${refusal.slice(0, 24)})`, async () => {
    const proxy = await olderBoard(refusal);
    try {
      for (const [name, run] of [['mac', (a) => mac(a, proxy.address().port)], ['windows', (a) => winAt(proxy.address().port, a)]]) {
        if (name === 'mac' && SKIP_POSIX_SHELL) continue;
        const n = newTask(`Old note ${name}`);
        const r = await run(['task', 'close', pid, String(n), '--note', 'evidence']);
        assert.equal(r.code, 1, name + ': ' + r.out);
        assert.match(r.out, new RegExp(`This Kosmos is older than --note, so task ${n} was not closed`), name + ': ' + r.out);
        assert.ok(!closed(n), name);
      }
    } finally { proxy.close(); }
  });
}

test('#11805: on a board that ignores the body, a --replaced-by close says the note was dropped too', async () => {
  const proxy = await olderBoard(null);
  try {
    for (const [name, run] of [['mac', (a) => mac(a, proxy.address().port)], ['windows', (a) => winAt(proxy.address().port, a)]]) {
      if (name === 'mac' && SKIP_POSIX_SHELL) continue;
      const keep = newTask(`Keeper old ${name}`);
      const n = newTask(`Ignored ${name}`);
      const r = await run(['task', 'close', pid, String(n), '--replaced-by', String(keep), '--note', 'evidence']);
      assert.equal(r.code, 1, name + ': ' + r.out);
      assert.match(r.out, /did not record what replaced it/, name + ': ' + r.out);
      assert.match(r.out, /The note was not recorded either/, name + ': ' + r.out);
      assert.deepEqual(saidOf(n), [], name);
    }
  } finally { proxy.close(); }
});

test('#11805: a recorded note counts toward the hourly limit, so the next one is refused before closing', async () => {
  projects.mutate(pid, (p) => ({ ...p, agents: [...new Set([...(p.agents || []), 'nova'])] }));
  const board = fleet.install([fleet.agent('mara', { state: 'idle' }), fleet.agent('nova', { state: 'idle' })]);
  setTaskMsgCapForTests(1);
  try {
    const nova = sendertoken.mint('nova');
    assert.ok(nova.ok);
    const close = (n) => fetch(`${base}/api/project/${pid}/task/${n}/close`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': nova.token }, body: JSON.stringify({ note: 'evidence' }) });
    const a = newTask('Counted one');
    const b = newTask('Counted two');
    const first = await close(a);
    assert.equal(first.status, 200, await first.clone().text());
    assert.equal((await first.json()).noteRecorded, true);
    const second = await close(b);
    assert.equal(second.status, 429, await second.clone().text());
    assert.ok(!closed(b), 'a refused note closed the task');
    assert.deepEqual(saidOf(b), []);
  } finally { setTaskMsgCapForTests(); board.restore(); }
});

test('#11810: evidence that starts with -- is a note; only one of close\'s own options is refused', async () => {
  for (const [name, run] of [['mac', mac], ['windows', win]]) {
    if (name === 'mac' && SKIP_POSIX_SHELL) continue;
    const n = newTask(`Dashes ${name}`);
    const r = await run(['task', 'close', pid, String(n), '--note', '--with-built closed both seats']);
    assert.equal(r.code, 0, name + ': ' + r.out + (r.err || ''));
    assert.ok(closed(n), name);
    assert.deepEqual(saidOf(n), ['--with-built closed both seats'], name);
    for (const opt of ['--with-built', '--not-run', '--replaced-by', '--no-longer-needed', '--note']) {
      const m = newTask(`Opt ${opt} ${name}`);
      const o = await run(['task', 'close', pid, String(m), '--note', opt]);
      assert.equal(o.code, 2, name + ' ' + opt + ': ' + o.out + (o.err || ''));
      assert.match(o.out + (o.err || ''), /--note needs the evidence after it/, name + ' ' + opt);
      assert.ok(!closed(m), name + ' ' + opt);
    }
  }
});

test('#11810: a note of only control characters is blank on the board and on both CLIs', async () => {
  for (const [name, run] of [['mac', mac], ['windows', win]]) {
    if (name === 'mac' && SKIP_POSIX_SHELL) continue;
    const n = newTask(`Ctrl ${name}`);
    const r = await run(['task', 'close', pid, String(n), '--note', '\x01\x02']);
    assert.equal(r.code, 2, name + ': ' + r.out + (r.err || ''));
    assert.match(r.out + (r.err || ''), /--note needs the evidence after it/);
    assert.ok(!closed(n), name);
  }
  const m = newTask('Ctrl route');
  const res = await fetch(`${base}/api/project/${pid}/task/${m}/close`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ note: '\u0001 \u007f' }) });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /the note is empty/);
  assert.ok(!closed(m));
  assert.deepEqual(saidOf(m), []);
});

test('#11810: a malformed close is told its own reason before the hourly note limit', async () => {
  setTaskMsgCapForTests(0);
  try {
    const n = newTask('Order');
    const res = await fetch(`${base}/api/project/${pid}/task/${n}/close`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ note: 'evidence', withBuilt: 'yes' }) });
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /withBuilt has to be true or false/);
    // CONTROL: a well-formed close with a note is still held to the limit.
    const ok = await fetch(`${base}/api/project/${pid}/task/${n}/close`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ note: 'evidence', withBuilt: false }) });
    assert.equal(ok.status, 429);
    assert.ok(!closed(n));
  } finally { setTaskMsgCapForTests(); }
});

test('#11805 CONTROL: a close with no --note records no message', { skip: SKIP_POSIX_SHELL }, async () => {
  const n = newTask('Plain close');
  const r = await mac(['task', 'close', pid, String(n)]);
  assert.equal(r.code, 0, r.out);
  assert.ok(closed(n));
  assert.deepEqual(saidOf(n), []);
  assert.doesNotMatch(r.out, /note (is|was not) recorded/i);
});

test('#11805: the route refuses a note that is not text, and closes nothing', async () => {
  const n = newTask('Not text');
  const res = await fetch(`${base}/api/project/${pid}/task/${n}/close`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ note: 5 }) });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /the note has to be text/);
  assert.ok(!closed(n));
});
