'use strict';
/* kosmos#10088: "Download my Kosmos", the two board routes, against a real sandboxed board.
 *   GET /api/export/summary    what goes in, by folder, and what is left out
 *   GET /api/export/download   the zip
 * The person's only: an agent token and a cross-site request are refused on both. The zip itself is
 * engine/dataexport-10088.test.js's; here it is read back by Python's zipfile, an independent reader, when present.
 *
 *   node --test server.export-10088.test.js
 */
require('./test-support/tmpscope');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-export-10088-')));
process.env.HOME = SANDBOX;
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
for (const d of ['data', 'projects', 'workers', 'launch']) fs.mkdirSync(path.join(SANDBOX, d), { recursive: true });

const { start, server, _setExportInputsForTest, remoteStepUpRefusal, REMOTE_RECENT_SECS, REMOTE_STEP_UP_RECENT } = require('./server');

const KEY = 'sk-ant-api03-' + 'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0';
const AGENT = path.join(SANDBOX, 'workers', 'ada');
let base;

test.before(async () => {
  fs.mkdirSync(AGENT, { recursive: true });
  fs.mkdirSync(path.join(SANDBOX, 'projects', 'garden'), { recursive: true });
  fs.writeFileSync(path.join(AGENT, 'CLAUDE.md'), '# Ada\n');
  fs.writeFileSync(path.join(AGENT, 'notes.md'), `key ${KEY} end\n`);
  fs.writeFileSync(path.join(SANDBOX, 'projects', 'garden', 'beds.md'), 'three beds\n');
  // The backup's own inputs read this computer's real provider folders; the route is tested on a world of its own.
  _setExportInputsForTest(() => ({ workersDir: path.join(SANDBOX, 'workers'), projectsDir: path.join(SANDBOX, 'projects'), agents: [{ id: 'ada', dir: AGENT }], projects: [], sessions: () => [], protect: [path.join(SANDBOX, 'data')] }));
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => {
  _setExportInputsForTest(null);
  try { server.close(); } catch { /* closed */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

function get(urlPath, headers = {}) {
  return new Promise((resolve) => {
    const u = new URL(base + urlPath);
    const req = require('node:http').request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: 'GET', headers, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', (err) => resolve({ status: 0, headers: {}, body: Buffer.alloc(0), err }));
    req.end();
  });
}

test('#10088: the summary lists the folders with counts and sizes', async () => {
  const r = await get('/api/export/summary', { 'sec-fetch-site': 'same-origin' });
  assert.equal(r.status, 200, r.body.toString());
  const s = JSON.parse(r.body.toString());
  const byName = Object.fromEntries(s.roots.map((x) => [x.name, x]));
  assert.equal(byName.workers.files, 2);
  assert.equal(byName.projects.bytes, 'three beds\n'.length);
  assert.equal(s.tooLarge, null);
});

test('#10088: the download is a zip of the work, with the key masked', async () => {
  const r = await get('/api/export/download', { 'sec-fetch-site': 'same-origin' });
  assert.equal(r.status, 200);
  assert.equal(r.headers['content-type'], 'application/zip');
  assert.match(String(r.headers['content-disposition']), /attachment; filename="Kosmos-\d{4}-\d{2}-\d{2}\.zip"/);
  assert.ok(r.body.includes(Buffer.from('three beds')), 'CONTROL: the project file is in the bytes');
  assert.ok(!r.body.includes(Buffer.from(KEY)), 'the key is in the download');
  let py = true;
  try { execFileSync('python3', ['-I', '-c', 'import zipfile']); } catch { py = false; }
  if (py) {
    const out = execFileSync('python3', ['-I', '-c', 'import sys,zipfile,io; z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); assert z.testzip() is None; print("\\n".join(sorted(z.namelist())))'], { input: r.body }).toString();
    // kosmos#9689: on Windows Python's print ends each line with \r\n; the names are what is checked, not the line ending.
    assert.deepEqual(out.trim().split(/\r?\n/), ['Kosmos/LEFT-OUT.txt', 'Kosmos/projects/garden/beds.md', 'Kosmos/workers/ada/CLAUDE.md', 'Kosmos/workers/ada/notes.md']);
  }
});

test('#10088: an agent token, a request with no browser headers, or another website, is refused on both routes', async () => {
  for (const p of ['/api/export/summary', '/api/export/download']) {
    const agent = await get(p, { 'sec-fetch-site': 'same-origin', 'x-kosmos-agent-token': 'any' });
    assert.notEqual(agent.status, 200, `${p} answered an agent token`);
    assert.ok(!agent.body.includes(Buffer.from('three beds')), `${p} gave an agent the work`);
    const bare = await get(p);
    if (p === '/api/export/summary') {
      assert.notEqual(bare.status, 200, `${p} answered a request with no browser's headers`);
      assert.ok(!bare.body.includes(Buffer.from('three beds')), `${p} gave a bare request the work`);
    } else {
      /* Button review 4: the Mac app's own download at this computer carries no Sec-Fetch-* (#7952), so the download takes
         a signed-in request with no agent token and no Sec-Fetch-Site. isViaScreen was only ever advisory (a local
         process can send the header); the agent token and the sign-in are what hold. */
      assert.equal(bare.status, 200, `${p} refused the Mac app's own download (no Sec-Fetch-*)`);
    }
    const cross = await get(p, { 'sec-fetch-site': 'cross-site' });
    assert.notEqual(cross.status, 200, `${p} answered another website`);
    assert.ok(!cross.body.includes(Buffer.from('three beds')), `${p} gave another website the work`);
  }
  assert.equal((await get('/api/export/summary', { 'sec-fetch-site': 'same-origin' })).status, 200, 'CONTROL: the person is answered');
});

test('#10088: the page\'s look (?check=1) is answered from the summary, and summaries asked at once share one walk', async () => {
  const snap = require('./engine/backupsnapshot');
  const real = snap.listRoots;
  let walks = 0;
  snap.listRoots = async (...a) => { walks += 1; await new Promise((r) => setTimeout(r, 150)); return real(...a); };   // slow, so the three asks overlap
  try {
    assert.equal((await get('/api/export/download?check=1', { 'sec-fetch-site': 'same-origin' })).status, 204);
    walks = 0;
    const [a, b, c] = await Promise.all([1, 2, 3].map(() => get('/api/export/summary', { 'sec-fetch-site': 'same-origin' })));
    assert.equal(a.status, 200);
    assert.deepEqual(JSON.parse(a.body.toString()), JSON.parse(c.body.toString()));
    assert.equal(b.status, 200);
    assert.equal(walks, 1, 'three summaries asked at once walked the folders once');
    // kosmos#10157 review 3: a click's look that comes while the page's summary is under way joins it, one walk.
    walks = 0;
    // The summary first, for certain (review 12: two requests at once arrive in either order): the look is sent once
    // the summary's walk has begun.
    const sumP = get('/api/export/summary', { 'sec-fetch-site': 'same-origin' });
    for (let i = 0; i < 2000 && walks === 0; i++) await new Promise((r) => setTimeout(r, 5));
    assert.equal(walks, 1, 'CONTROL: the summary walk did not begin');
    const [sum, look] = await Promise.all([sumP, get('/api/export/download?check=1', { 'sec-fetch-site': 'same-origin' })]);
    assert.deepEqual([sum.status, look.status], [200, 204]);
    assert.equal(walks, 1, 'a look during the summary walked the folders a second time');
    // CONTROL: two looks alone share one walk too (EXPORT_LOOK).
    walks = 0;
    await Promise.all([1, 2].map(() => get('/api/export/download?check=1', { 'sec-fetch-site': 'same-origin' })));
    assert.equal(walks, 1, 'two looks at once walked twice');
    // cl-16: a look, then a summary (queued behind it), then a second look. The summary's own walk is held shut; the
    // second look must still be answered, by the running look, not after that walk.
    walks = 0;
    let open, open1;
    const gate = new Promise((r) => { open = r; });
    const gate1 = new Promise((r) => { open1 = r; });   // cl-18: the first look's walk is held too, so nothing races a clock
    snap.listRoots = async (...a) => { walks += 1; await (walks >= 2 ? gate : gate1); return real(...a); };
    const look1 = get('/api/export/download?check=1', { 'sec-fetch-site': 'same-origin' });
    for (let i = 0; i < 2000 && walks === 0; i++) await new Promise((r) => setTimeout(r, 5));
    const sum2 = get('/api/export/summary', { 'sec-fetch-site': 'same-origin' });
    let l2 = null;
    const look2 = get('/api/export/download?check=1', { 'sec-fetch-site': 'same-origin' }).then((r) => { l2 = r; });
    await new Promise((r) => setTimeout(r, 300));   // both reach the board while the first walk is held
    open1();
    await look1;
    for (let i = 0; i < 1000 && !l2; i++) await new Promise((r) => setTimeout(r, 5));
    const answeredWhileHeld = !!l2;
    open();
    await Promise.all([sum2, look2]);
    assert.equal(walks, 2, 'CONTROL: the summary walked once after the look');
    assert.ok(answeredWhileHeld, 'the second look waited for the summary\'s own walk');
    assert.equal(l2.status, 204);
  } finally { snap.listRoots = real; }
});

test('#10088: the look says what the click would meet when there is nothing to export', async () => {
  _setExportInputsForTest(() => ({ workersDir: path.join(SANDBOX, 'no-such-workers'), agents: [], projects: [], sessions: () => [], protect: [] }));
  try {
    const r = await get('/api/export/download?check=1', { 'sec-fetch-site': 'same-origin' });
    assert.notEqual(r.status, 204, 'the look said fine for a click that would be refused');
  } finally {
    _setExportInputsForTest(() => ({ workersDir: path.join(SANDBOX, 'workers'), projectsDir: path.join(SANDBOX, 'projects'), agents: [{ id: 'ada', dir: AGENT }], projects: [], sessions: () => [], protect: [path.join(SANDBOX, 'data')] }));
  }
});

test('#10088: HEAD answers the download\'s headers and no body', async () => {
  const r = await new Promise((resolve) => {
    const u = new URL(base + '/api/export/download');
    const req = require('node:http').request({ host: u.hostname, port: u.port, path: u.pathname, method: 'HEAD', headers: { 'sec-fetch-site': 'same-origin' }, agent: false }, (res) => { res.resume(); res.on('end', () => resolve(res)); });
    req.end();
  });
  assert.equal(r.statusCode, 200);
  assert.equal(r.headers['content-type'], 'application/zip');
});

test('#10088: a remote sign-in must be recent to take the export, whatever its age otherwise allows', () => {
  const t = Math.floor(Date.now() / 1000);
  const caps = new Set(['session-headers']);
  const remote = (age, method) => ({ method, headers: { 'sec-fetch-site': 'same-origin', 'x-forwarded-host': 'hers.kosmos.invalid', 'x-forwarded-for': '203.0.113.9', 'x-kosmos-session-iat': String(t - age), 'x-kosmos-session-second': '1' } });
  for (const method of ['GET', 'HEAD']) {
    assert.equal(remoteStepUpRefusal(remote(30, method), '/api/export/download', t, caps), null, `${method}: half a minute old`);
    assert.equal(remoteStepUpRefusal(remote(REMOTE_RECENT_SECS + 1, method), '/api/export/download', t, caps), REMOTE_STEP_UP_RECENT, `${method}: just past`);
    assert.equal(remoteStepUpRefusal(remote(3 * 86400, method), '/api/export/download', t, caps), REMOTE_STEP_UP_RECENT, `${method}: three days old`);
  }
  assert.equal(remoteStepUpRefusal(remote(3 * 86400, 'GET'), '/api/export/summary', t, caps), null, 'CONTROL: the summary (counts and names) is not held to it');
});

test('#10088: one download at a time, and the place is given back when a download ends or fails', async () => {
  const big = path.join(AGENT, 'Files', 'big.bin');
  fs.mkdirSync(path.dirname(big), { recursive: true });
  fs.writeFileSync(big, require('node:crypto').randomBytes(24 * 1024 * 1024));
  try {
    // The first is held open: its reader stops reading at its first bytes.
    let first;
    const held = new Promise((resolve) => {
      const u = new URL(base + '/api/export/download');
      const rq = require('node:http').request({ host: u.hostname, port: u.port, path: u.pathname, headers: { 'sec-fetch-site': 'same-origin' }, agent: false }, (res) => {
        first = res;
        res.once('data', () => { res.pause(); resolve(); });
      });
      rq.end();
    });
    await held;
    assert.equal((await get('/api/export/download', { 'sec-fetch-site': 'same-origin' })).status, 429, 'a second download while the first runs');
    await new Promise((resolve) => { first.on('end', resolve); first.resume(); });
    assert.equal((await get('/api/export/download', { 'sec-fetch-site': 'same-origin' })).status, 200, 'the place came back when the first ended');
    // A run that fails before its first byte gives the place back too.
    _setExportInputsForTest(() => ({ workersDir: path.join(SANDBOX, 'no-such-workers'), agents: [], projects: [], sessions: () => [], protect: [] }));
    assert.notEqual((await get('/api/export/download', { 'sec-fetch-site': 'same-origin' })).status, 200);
  } finally {
    _setExportInputsForTest(() => ({ workersDir: path.join(SANDBOX, 'workers'), projectsDir: path.join(SANDBOX, 'projects'), agents: [{ id: 'ada', dir: AGENT }], projects: [], sessions: () => [], protect: [path.join(SANDBOX, 'data')] }));
    fs.rmSync(big, { force: true });
  }
  assert.equal((await get('/api/export/download', { 'sec-fetch-site': 'same-origin' })).status, 200, 'the place came back after a failed run');
});

test('#10088: through the board, a remote request for the download or its look meets the remote sign-in gate', async () => {
  // The gate's answer to an age needs this computer's Kosmos+ connector, which a test board has not got; the age itself is
  // the test above. This one proves the routes reach the gate, for the click and for the look, as GETs.
  const t = Math.floor(Date.now() / 1000);
  const remote = { 'sec-fetch-site': 'same-origin', 'x-forwarded-host': 'hers.kosmos.invalid', 'x-forwarded-for': '203.0.113.9', 'x-kosmos-session-iat': String(t - 3 * 86400), 'x-kosmos-session-second': '1' };
  // The download proper meets the gate as an empty 204 (nothing to save; button reviews 1 and 6); the look carries its sentence.
  const dl = await get('/api/export/download', remote);
  assert.equal(dl.status, 204, 'the download let a remote request through: ' + dl.status);
  assert.equal(dl.body.length, 0);
  for (const p of ['/api/export/download?check=1']) {
    const r = await get(p, remote);
    assert.ok(![200, 204].includes(r.status), p + ' let a remote request through: ' + r.status);
    assert.match(r.body.toString(), /"code":"remote_step_up/, p + ' was refused, but not by the remote sign-in gate: ' + r.body.toString());
    assert.ok(!r.body.includes(Buffer.from('three beds')), p + ' gave a remote request the work');
  }
  assert.equal((await get('/api/export/summary', remote)).status, 200, 'CONTROL: the same remote request is answered on the ungated summary');
});

test('#10088: the head is sent once the walk is done, before any file is read, so a slow start cannot hold it back', async () => {
  const snap = require('./engine/backupsnapshot');
  const real = snap.yielder;
  let release;
  const gate = new Promise((r) => { release = r; });
  snap.yielder = () => async () => { await gate; };   // the file loop waits before its first file
  try {
    const u = new URL(base + '/api/export/download');
    let headed = null;
    const done = new Promise((resolve) => {
      const rq = require('node:http').request({ host: u.hostname, port: u.port, path: u.pathname, headers: { 'sec-fetch-site': 'same-origin' }, agent: false }, (res) => {
        headed = res.statusCode;
        res.resume(); res.on('end', resolve);
      });
      rq.end();
    });
    const until = Date.now() + 5000;
    while (headed === null && Date.now() < until) await new Promise((r) => setTimeout(r, 20));
    assert.equal(headed, 200, 'no head while the first file was still being read');
    release();
    await done;
  } finally { release(); snap.yielder = real; }
});

test('#10088 button review 1: the page\'s marked reads (Safari before 16.4 sends no Sec-Fetch-Site) are answered; an agent token is not', async () => {
  const marked = { 'x-kosmos-page': 'export' };
  assert.equal((await get('/api/export/summary', marked)).status, 200, 'the summary');
  assert.equal((await get('/api/export/download?check=1', marked)).status, 204, 'the look');
  assert.notEqual((await get('/api/export/download', { ...marked, 'x-kosmos-agent-token': 'any' })).status, 200, 'an agent with the mark, on the download');
  assert.notEqual((await get('/api/export/summary', { ...marked, 'x-kosmos-agent-token': 'any' })).status, 200, 'an agent with the mark');
  const unmarked = await get('/api/export/download?check=1', {});
  assert.equal(unmarked.status, 403, 'CONTROL: unmarked, with no browser headers, the look is refused');
  assert.equal(JSON.parse(unmarked.body.toString()).code, 'export_look_unrecognised', 'the page cannot tell this refusal from the others');
  assert.notEqual((await get('/api/export/summary', {})).status, 200, 'CONTROL: unmarked, with no browser headers, the summary is refused');
});

test('#10088 button review 1: a remote sign-in refusal reaching the download navigation is an empty 204, never a body to save', async () => {
  const remote = { 'x-forwarded-host': 'hers.kosmos.invalid', 'x-forwarded-for': '203.0.113.9', 'x-kosmos-session-iat': '1', 'x-kosmos-session-second': '1' };
  const nav = await get('/api/export/download', { ...remote, 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'navigate' });
  assert.equal(nav.status, 204);
  assert.equal(nav.body.length, 0);
  const look = await get('/api/export/download?check=1', { ...remote, 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' });
  assert.equal(look.status, 403, 'CONTROL: the look still gets the sentence');
  // A test board has no Kosmos+ connector, so the gate's answer is "not known yet"; the age refusals need one (above).
  assert.equal(JSON.parse(look.body.toString()).code, 'remote_step_up_unavailable');
  // The keyed download (old Safari: no Sec-Fetch-Mode, a bdl key) gets the same empty 204 at the gate.
  const keyed = await get('/api/export/download?bdl=' + 'ab'.repeat(32), remote);
  assert.equal(keyed.status, 204, 'a keyed download got a body to save: ' + keyed.body.toString().slice(0, 120));
  assert.equal(keyed.body.length, 0);
  // The Mac app's download over Kosmos+ (marked same-origin, no Sec-Fetch-Mode, no key): empty too, so no app alert.
  const app = await get('/api/export/download', { ...remote, 'sec-fetch-site': 'same-origin' });
  assert.equal(app.status, 204, 'the app\u2019s download got a body: ' + app.body.toString().slice(0, 120));
  assert.equal(app.body.length, 0);
});

test('#10088 button review 3: the look says busy only for a download that is not its own click\'s (one ticket, no clock)', async () => {
  const snap = require('./engine/backupsnapshot');
  const real = snap.yielder;
  let release;
  const gate = new Promise((r) => { release = r; });
  snap.yielder = () => async () => { await gate; };   // the first download is held in its file loop
  try {
    const u = new URL(base + '/api/export/download');
    const done = new Promise((resolve) => {
      require('node:http').request({ host: u.hostname, port: u.port, path: u.pathname + '?t=mine', headers: { 'sec-fetch-site': 'same-origin' }, agent: false }, (res) => { res.resume(); res.on('end', resolve); }).end();
    });
    await new Promise((r) => setTimeout(r, 200));
    const so = { 'sec-fetch-site': 'same-origin' };
    assert.equal((await get('/api/export/download?check=1&t=mine', so)).status, 204, 'a look beside its own click\u2019s download is not busy');
    await new Promise((r) => setTimeout(r, 3300));
    assert.equal((await get('/api/export/download?check=1&t=mine', so)).status, 204, 'a late look of its own click is still not busy');
    const busy = await get('/api/export/download?check=1&t=theirs', so);
    assert.equal(busy.status, 429, 'another click\u2019s look while this download runs: ' + busy.status);
    assert.match(busy.body.toString(), /already under way/);
    assert.equal((await get('/api/export/download?check=1', so)).status, 429, 'a look with no ticket while a download runs');
    const appBusy = await get('/api/export/download?t=app');   // the Mac app's own download here: no Sec-Fetch-*
    assert.equal(appBusy.status, 204, 'the app\u2019s busy download got a body for an alert');
    assert.equal(appBusy.body.length, 0);
    const script = await get('/api/export/download');   // signed in, no Sec-Fetch-*, not the page's: the sentence
    assert.equal(script.status, 429, 'a script\u2019s refused download read as success');
    for (const t of ['b', 'c']) await get('/api/export/download?t=' + t, so);   // two more refused clicks
    assert.equal((await get('/api/export/download?t=late', so)).status, 429, 'a second click\u2019s download while this one runs');
    release();
    await done;
    assert.equal((await get('/api/export/download?check=1&t=theirs', so)).status, 204, 'CONTROL: once it ends, not busy');
    assert.equal((await get('/api/export/download?check=1&t=late', so)).status, 429, 'the refused click\u2019s late look, after the other download ended, said nothing');
    assert.equal((await get('/api/export/download?check=1&t=app', so)).status, 429, 'an earlier refused ticket was forgotten once later ones were refused');
  } finally { release(); snap.yielder = real; }
});
