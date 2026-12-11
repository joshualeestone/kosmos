'use strict';
/* kosmos#10088: "Download my Kosmos". The zip is read back with a reader written here (central directory, then each
   local header and its bytes, CRC checked), so a zip that only looks right fails. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
require('../test-support/tmpscope');   // #9104: before anything that is not a Node builtin
const dataexport = require('./dataexport');

const KEY = 'sk-ant-api03-' + 'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0';

function unzip(buf) {
  let e = buf.length - 22;
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e -= 1;
  assert.ok(e >= 0, 'no end record: the zip is cut');
  const count = buf.readUInt16LE(e + 10);
  let at = buf.readUInt32LE(e + 16);
  const out = new Map();
  for (let i = 0; i < count; i++) {
    assert.strictEqual(buf.readUInt32LE(at), 0x02014b50, 'a central record');
    const crc = buf.readUInt32LE(at + 16) >>> 0;
    const size = buf.readUInt32LE(at + 24);
    const nlen = buf.readUInt16LE(at + 28), xlen = buf.readUInt16LE(at + 30), clen = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nlen).toString('utf8');
    assert.strictEqual(buf.readUInt32LE(local), 0x04034b50, `a local header for ${name}`);
    const lnlen = buf.readUInt16LE(local + 26), lxlen = buf.readUInt16LE(local + 28);
    const data = buf.subarray(local + 30 + lnlen + lxlen, local + 30 + lnlen + lxlen + size);
    assert.strictEqual(zlib.crc32(data) >>> 0, crc, `the CRC of ${name}`);
    out.set(name, data);
    at += 46 + nlen + xlen + clen;
  }
  return out;
}

function world() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dataexport-10088-')));
  const workers = path.join(root, 'workers');
  const agent = path.join(workers, 'ada');
  const projects = path.join(root, 'projects');
  fs.mkdirSync(path.join(agent, 'Files'), { recursive: true });
  fs.mkdirSync(path.join(projects, 'garden'), { recursive: true });
  fs.writeFileSync(path.join(agent, 'CLAUDE.md'), '# Ada\nYou write the garden plan.\n');
  fs.writeFileSync(path.join(agent, 'Files', 'plan.bin'), Buffer.from([0, 1, 2, 3, 255, 254, 10, 13]));
  fs.writeFileSync(path.join(agent, 'notes.md'), `the key is ${KEY} and the rest stays\n`);
  fs.writeFileSync(path.join(agent, '.env'), 'NOTHING=here\n');
  fs.writeFileSync(path.join(projects, 'garden', 'beds.md'), 'three beds\n');
  const input = { workersDir: workers, projectsDir: projects, agents: [{ id: 'ada', dir: agent }], projects: [], sessions: () => [], protect: [] };
  return { root, input, done: () => fs.rmSync(root, { recursive: true, force: true }) };
}

async function zipOf(input, deps) {
  const parts = [];
  const res = await dataexport.writeExport(input, async (b) => { parts.push(Buffer.from(b)); }, deps);
  return { res, files: unzip(Buffer.concat(parts)) };
}

test('#10088: the work is in the zip, byte for byte, under Kosmos/<root>/', async () => {
  const w = world();
  try {
    const { files } = await zipOf(w.input);
    assert.strictEqual(files.get('Kosmos/workers/ada/CLAUDE.md').toString(), '# Ada\nYou write the garden plan.\n');
    assert.deepStrictEqual([...files.get('Kosmos/workers/ada/Files/plan.bin')], [0, 1, 2, 3, 255, 254, 10, 13]);
    assert.strictEqual(files.get('Kosmos/projects/garden/beds.md').toString(), 'three beds\n');
  } finally { w.done(); }
});

test('#10088: a credential never leaves: a key inside text is masked, an env file is left out, both are listed', async () => {
  const w = world();
  try {
    const { res, files } = await zipOf(w.input);
    // Control first: the file is there, so the search below looks at real bytes.
    const notes = files.get('Kosmos/workers/ada/notes.md');
    assert.ok(notes && notes.toString().includes('the rest stays'), 'the masked file is kept');
    for (const [name, data] of files) assert.ok(!data.toString('latin1').includes(KEY), `no key in ${name}`);
    assert.ok(!files.has('Kosmos/workers/ada/.env'), 'the env file is not in the zip');
    const left = files.get('Kosmos/LEFT-OUT.txt').toString();
    assert.match(left, /Files kept with a credential replaced:\n {2}workers\/ada\/notes\.md/);
    assert.match(left, /Files left out:[\s\S]*workers\/ada\/\.env: /);
    assert.strictEqual(res.masked, 1);
  } finally { w.done(); }
});

test('#10088: a link is never followed out of the work', { skip: process.platform === 'win32' && 'links need admin on Windows' }, async () => {
  const w = world();
  try {
    const outside = path.join(w.root, 'outside.txt');
    fs.writeFileSync(outside, 'not the person\'s Kosmos\n');
    fs.symlinkSync(outside, path.join(w.input.agents[0].dir, 'link.txt'));
    const { files } = await zipOf(w.input);
    assert.ok(files.has('Kosmos/workers/ada/CLAUDE.md'), 'control: the export ran');
    for (const [name, data] of files) if (name !== 'Kosmos/LEFT-OUT.txt') assert.ok(!data.toString().includes('not the person'), `${name} holds the outside file`);
  } finally { w.done(); }
});

test('#10088: the summary counts what the zip will hold, and says when one zip cannot', async () => {
  const w = world();
  try {
    const s = await dataexport.summary(w.input);
    assert.strictEqual(s.ok, true);
    const byName = Object.fromEntries(s.roots.map((r) => [r.name, r]));
    assert.strictEqual(byName.projects.files, 1);
    assert.strictEqual(byName.projects.bytes, 'three beds\n'.length);
    assert.strictEqual(s.tooLarge, null);
    const { res } = await zipOf(w.input);
    assert.strictEqual(res.files, s.files - res.skipped + s.skipped, 'every listed file is either in the zip or counted as left out');
  } finally { w.done(); }
});

test('#10088: a world past the limit is refused before the first byte; one that grows past it while written stops', async () => {
  const w = world();
  try {
    const wrote = [];
    const put = async (b) => { wrote.push(b); };
    await assert.rejects(dataexport.writeExport(w.input, put, { maxEntries: 2 }), /more than \d+ files/);
    await assert.rejects(dataexport.writeExport(w.input, put, { maxBytes: 8 }), /more than .* GB/);
    assert.equal(wrote.length, 0, 'nothing was written before the refusal');
    // Review 8: listed sizes fit, the headers do not. Judged before the first byte now, never cut part way.
    const s = await dataexport.summary(w.input);
    await assert.rejects(dataexport.writeExport(w.input, put, { maxBytes: s.bytes + 1 }), /more than .* GB/);
    assert.equal(wrote.length, 0, 'the headers were not counted before the first byte');
    // What the look passes is written whole, though LEFT-OUT.txt takes it past maxBytes: that is the margin's use.
    const fits = await zipOf(w.input, { maxBytes: s.bytes + 4096 });
    assert.ok(fits.files.has('Kosmos/LEFT-OUT.txt'), 'a Kosmos the up-front check passed was cut while written');
    // Past the format's own bound while writing: stopped, never a wrong zip.
    await assert.rejects(zipOf(w.input, { hardBytes: 64 }), /grew past what one download can hold/);
  } finally { w.done(); }
});

test('#10088: text over the backup\'s MAX_TEXT is never scanned, and is named', async () => {
  const w = world();
  try {
    const { MAX_TEXT } = require('./backupsnapshot');
    fs.writeFileSync(path.join(w.input.agents[0].dir, 'long.jsonl'), Buffer.alloc(MAX_TEXT + 1, 'a'));
    const { files } = await zipOf(w.input);
    assert.ok(files.has('Kosmos/workers/ada/CLAUDE.md'), 'CONTROL: the export ran');
    assert.ok(!files.has('Kosmos/workers/ada/long.jsonl'));
    assert.match(files.get('Kosmos/LEFT-OUT.txt').toString(), /workers\/ada\/long\.jsonl: text larger than 4 MB/);
  } finally { w.done(); }
});

test('#10088: a stop that arrives as an event (a timer, as the response\'s close is) ends a run of skipped files', async () => {
  const w = world();
  try {
    const many = path.join(w.input.agents[0].dir, 'many');
    fs.mkdirSync(many);
    // gzip magic: each is read and skipped by the scan, so nothing is written between them.
    for (let i = 0; i < 4000; i++) fs.writeFileSync(path.join(many, `f${i}.bin`), Buffer.from([0x1f, 0x8b, 8, 0, i & 255]));
    // The timer is armed when the loop first asks (the walk before it yields too, so a timer armed earlier would fire
    // before the loop and prove nothing): only a loop that lets the event loop turn can see it.
    let stop = false, armed = false, asked = 0;
    const aborted = () => { asked += 1; if (!armed) { armed = true; setTimeout(() => { stop = true; }, 0); } return stop; };
    await assert.rejects(dataexport.writeExport(w.input, async () => {}, { aborted }), /stopped/);
    assert.ok(asked < 4000, `it stopped partway (asked ${asked} times), not at the end`);
    const { res } = await zipOf(w.input, { aborted: () => false });
    assert.ok(res.skipped >= 4000, 'CONTROL: unstopped, the run goes through every file');
  } finally { w.done(); }
});

test('#10088: transcript roots sharing one folder keep their own names in the summary', async () => {
  const w = world();
  try {
    const shared = path.join(w.root, 'codex-sessions');
    fs.mkdirSync(shared);
    fs.writeFileSync(path.join(shared, 'ada.jsonl'), '{"a":1}\n');
    fs.writeFileSync(path.join(shared, 'bob.jsonl'), '{"b":1}\n');
    w.input.sessions = (dir, seg) => [{ name: `sessions/${seg}/codex`, path: shared, optional: true, only: [`${seg}.jsonl`] }];
    w.input.agents.push({ id: 'bob', dir: path.join(w.input.workersDir, 'bob') });
    fs.mkdirSync(w.input.agents[1].dir);
    const s = await dataexport.summary(w.input);
    const rows = Object.fromEntries(s.roots.map((r) => [r.name, r.files]));
    assert.equal(rows['sessions/ada/codex'], 1, JSON.stringify(rows));
    assert.equal(rows['sessions/bob/codex'], 1, JSON.stringify(rows));
  } finally { w.done(); }
});

test('#10088: no workers folder, no export, said', async () => {
  const s = await dataexport.summary({ workersDir: path.join(os.tmpdir(), 'no-such-10088-' + process.pid), agents: [], projects: [], sessions: () => [], protect: [] });
  assert.strictEqual(s.ok, false);
  assert.match(s.because, /workers/);
});

test('#10088: a root named in several parts (agents/<id>) is summed under its own name, not its first segment', async () => {
  const w = world();
  try {
    const away = path.join(w.root, 'away', 'bo');
    fs.mkdirSync(away, { recursive: true });
    fs.writeFileSync(path.join(away, 'CLAUDE.md'), '# Bo\n');
    w.input.agents.push({ id: 'bo', dir: away });
    const s = await dataexport.summary(w.input);
    const names = s.roots.map((r) => r.name).sort();
    assert.ok(names.includes('agents/bo'), `agents/bo is a row of its own: ${names.join(', ')}`);
    assert.ok(!names.includes('agents'), 'no row is named by a first segment alone');
  } finally { w.done(); }
});

test('#10088: a download whose client is gone stops before the next file, even when nothing is being written', async () => {
  const w = world();
  try {
    let asked = 0;
    await assert.rejects(dataexport.writeExport(w.input, async () => {}, { aborted: () => { asked += 1; return true; } }), /stopped/);
    assert.equal(asked, 1, 'it stopped at the first file');
    // Control: not aborted, the same world exports.
    const { res } = await zipOf(w.input, { aborted: () => false });
    assert.ok(res.files >= 3);
  } finally { w.done(); }
});

test('#10088: exactly the most files one zip holds: refused before the first byte, never cut after it', async () => {
  const w = world();
  try {
    const s = await dataexport.summary(w.input);
    const wrote = [];
    // Room for every listed file but not LEFT-OUT.txt beside them: refused up front.
    await assert.rejects(dataexport.writeExport(w.input, async (b) => { wrote.push(b); }, { maxEntries: s.files }), /more than/);
    assert.equal(wrote.length, 0, 'nothing written before the refusal');
    const { files } = await zipOf(w.input, { maxEntries: s.files + 1 });
    assert.ok(files.has('Kosmos/LEFT-OUT.txt'), 'CONTROL: one more entry fits all of it');
  } finally { w.done(); }
});

test('#10088: a file scanned off the board\'s thread gives the same zip, key masked', async () => {
  const w = world();
  try {
    const here = await zipOf(w.input, { offThreadBytes: Number.MAX_SAFE_INTEGER });
    const off = await zipOf(w.input, { offThreadBytes: 0 });
    assert.deepEqual([...off.files.keys()].sort(), [...here.files.keys()].sort());
    for (const [name, data] of off.files) if (name !== 'Kosmos/LEFT-OUT.txt') assert.ok(data.equals(here.files.get(name)), `${name} differs off-thread`);
    for (const [name, data] of off.files) assert.ok(!data.toString('latin1').includes(KEY), `no key in ${name}`);
    // A worker that cannot start: the same answer, on this thread.
    const broken = await zipOf(w.input, { offThreadBytes: 0, scanWorkerFile: path.join(w.root, 'no-such-worker.js') });
    assert.ok(broken.files.get('Kosmos/workers/ada/notes.md').toString().includes('the rest stays'));
    for (const [name, data] of broken.files) assert.ok(!data.toString('latin1').includes(KEY), `no key in ${name} (fallback)`);
  } finally { w.done(); }
});

test('#10088: a file over MAX_FILE never counts against what one zip holds (it is never in it)', async () => {
  const w = world();
  try {
    const snap = Object.assign({}, require('./backupsnapshot'), { MAX_FILE: 100 });
    fs.writeFileSync(path.join(w.input.agents[0].dir, 'film.mov'), Buffer.alloc(5000, 7));
    const s = await dataexport.summary(w.input, { backupsnapshot: snap });
    assert.equal(s.tooBigFiles, 1);
    assert.ok(s.bytes < 1000, `the big file is not in the bytes: ${s.bytes}`);
    const { files } = await zipOf(w.input, { backupsnapshot: snap, maxBytes: 4000 });
    assert.ok(files.has('Kosmos/workers/ada/CLAUDE.md'), 'the export ran beside a file larger than its byte limit');
    assert.match(files.get('Kosmos/LEFT-OUT.txt').toString(), /film\.mov: larger than/);
  } finally { w.done(); }
});

function stubWorker(dir, body) {
  const f = path.join(dir, `stub-${Math.random().toString(16).slice(2)}.js`);
  fs.writeFileSync(f, `'use strict';\nconst { parentPort } = require('node:worker_threads');\nparentPort.postMessage({ ready: true });\n${body}\n`);
  return f;
}

test('#10088: at or over offThreadBytes the worker answers, not this thread', async () => {
  const w = world();
  try {
    const stamp = stubWorker(w.root, "parentPort.on('message', (m) => parentPort.postMessage({ id: m.id, ok: true, action: 'store', data: Buffer.from('OFF'), redacted: [] }));");
    const { files } = await zipOf(w.input, { offThreadBytes: 0, scanWorkerFile: stamp });
    assert.equal(files.get('Kosmos/workers/ada/CLAUDE.md').toString(), 'OFF');
    const below = await zipOf(w.input, { offThreadBytes: 1e9, scanWorkerFile: stamp });
    assert.notEqual(below.files.get('Kosmos/workers/ada/CLAUDE.md').toString(), 'OFF', 'CONTROL: below the bound this thread scans');
  } finally { w.done(); }
});

test('#10088: a worker that dies mid-file fails closed for that file, and never moves large files onto this thread', async () => {
  const w = world();
  try {
    const dies = stubWorker(w.root, "parentPort.on('message', () => process.exit(3));");
    const scanned = [];
    const scan = Object.assign({}, require('./backupscan'), { scanFile: (rel, buf) => { scanned.push(rel); return require('./backupscan').scanFile(rel, buf); } });
    const { files } = await zipOf(w.input, { offThreadBytes: 0, scanWorkerFile: dies, backupscan: scan });
    assert.deepEqual(scanned, [], 'nothing was scanned on this thread');
    assert.ok(!files.has('Kosmos/workers/ada/notes.md'));
    const left = files.get('Kosmos/LEFT-OUT.txt').toString();
    // The first file's worker died mid-file; after MAX_RESTARTS (two) more deaths the rest are not tried at all.
    assert.match(left, /projects\/garden\/beds\.md: it could not be checked$/m, 'the first file: the died-mid-file sentence');
    assert.match(left, /notes\.md: it could not be checked off the board\u2019s thread$/m, 'past the restarts: its own sentence');
  } finally { w.done(); }
});

test('#10088: a worker that errors (as an out-of-memory one does) never hands later files to this thread', async () => {
  const w = world();
  try {
    const throws = stubWorker(w.root, "parentPort.on('message', () => { throw new Error('as an OOM'); });");
    const scanned = [];
    const scan = Object.assign({}, require('./backupscan'), { scanFile: (rel, buf) => { scanned.push(rel); return require('./backupscan').scanFile(rel, buf); } });
    const { files } = await zipOf(w.input, { offThreadBytes: 0, scanWorkerFile: throws, backupscan: scan });
    assert.deepEqual(scanned, [], 'nothing was scanned on this thread');
    assert.ok(files.has('Kosmos/LEFT-OUT.txt'), 'CONTROL: the export finished');
    assert.ok(!files.has('Kosmos/workers/ada/CLAUDE.md'), 'a file no worker checked is left out');
  } finally { w.done(); }
});

test('#10268: no file is sent to the worker before its ready is read, and each is sent once it is', async () => {
  const w = world();
  try {
    // Throws on a file that arrives before it says ready (old code: that error came first and read as "cannot start",
    // so every file was scanned here); answers OFF to one that arrives after (a missing send would wait, then skip).
    const f = path.join(w.root, 'late-ready.js');
    fs.writeFileSync(f, "'use strict';\nconst { parentPort } = require('node:worker_threads');\nlet ready = false;\nparentPort.on('message', (m) => { if (!ready) throw new Error('as an OOM'); parentPort.postMessage({ id: m.id, ok: true, action: 'store', data: Buffer.from('OFF'), redacted: [] }); });\nsetTimeout(() => { ready = true; parentPort.postMessage({ ready: true }); }, 200);\n");
    const scanned = [];
    const scan = Object.assign({}, require('./backupscan'), { scanFile: (rel, buf) => { scanned.push(rel); return require('./backupscan').scanFile(rel, buf); } });
    const { files } = await zipOf(w.input, { offThreadBytes: 0, scanWorkerFile: f, backupscan: scan, scanWaitMs: 5000 });
    assert.deepEqual(scanned, [], 'nothing was scanned on this thread');
    assert.equal(String(files.get('Kosmos/workers/ada/CLAUDE.md')), 'OFF', 'the worker answered the file once it was ready');
  } finally { w.done(); }
});

test('#10088: a worker that never answers is ended after the wait, and the download finishes', async () => {
  const w = world();
  try {
    const silent = stubWorker(w.root, "parentPort.on('message', () => {});");
    /* #10301: the wait times the worker's START as well as its answer (a worker not ready by then counts as one that
       never started, and the file is scanned here and kept). 50 ms was less than a worker thread takes to start on a
       loaded Mac, so this test reds under load. CLAUDE.md is the second file, on a second worker, so the wait covers
       two starts; 2000 ms covers each, and the file is still left out after it. */
    const { files } = await zipOf(w.input, { offThreadBytes: 0, scanWorkerFile: silent, scanWaitMs: 2000 });
    assert.match(files.get('Kosmos/LEFT-OUT.txt').toString(), /CLAUDE\.md: it could not be checked$/m, 'the first file waited, then was left out');
  } finally { w.done(); }
});

test('#10088: LEFT-OUT.txt names the kind of credential replaced, never its value', async () => {
  const w = world();
  try {
    const left = (await zipOf(w.input)).files.get('Kosmos/LEFT-OUT.txt').toString();
    assert.match(left, /workers\/ada\/notes\.md \([a-z][^)]*\)/);
    assert.ok(!left.includes(KEY));
  } finally { w.done(); }
});

test('#10088: a worker that never says it is ready is one that cannot start: the files are scanned here, without waiting', async () => {
  const w = world();
  try {
    const hung = path.join(w.root, 'hung-worker.js');
    fs.writeFileSync(hung, "'use strict';\nsetInterval(() => {}, 1000);\n");   // loads, never says ready, never answers
    const scanned = [];
    const scan = Object.assign({}, require('./backupscan'), { scanFile: (rel, buf) => { scanned.push(rel); return require('./backupscan').scanFile(rel, buf); } });
    const { files } = await zipOf(w.input, { offThreadBytes: 0, scanWorkerFile: hung, scanWaitMs: 50, backupscan: scan });
    assert.ok(files.has('Kosmos/workers/ada/CLAUDE.md'), 'a file was left out because a worker never started');
    assert.ok(scanned.length >= 2, 'the files were scanned on this thread: ' + scanned.length);
  } finally { w.done(); }
});

test('#10088: started is called once, after the walk and before the first byte, and never for an export refused at the start', async () => {
  const w = world();
  try {
    const seen = [];
    await dataexport.writeExport(w.input, async () => { seen.push('put'); }, { started: () => seen.push('started') });
    assert.equal(seen[0], 'started');
    assert.equal(seen.filter((x) => x === 'started').length, 1);
    const none = [];
    await assert.rejects(dataexport.writeExport(w.input, async () => { none.push('put'); }, { started: () => none.push('started'), maxEntries: 1 }));
    assert.deepEqual(none, [], 'an export too large for one zip started anyway');
  } finally { w.done(); }
});

test('#10088: a worker that answers it could not scan a file leaves the file out, never scanning it here', async () => {
  const w = world();
  try {
    const refuses = stubWorker(w.root, "parentPort.on('message', (m) => parentPort.postMessage({ id: m.id, ok: false }));");
    const scanned = [];
    const scan = Object.assign({}, require('./backupscan'), { scanFile: (rel, buf) => { scanned.push(rel); return require('./backupscan').scanFile(rel, buf); } });
    const { files } = await zipOf(w.input, { offThreadBytes: 0, scanWorkerFile: refuses, backupscan: scan });
    assert.deepEqual(scanned, [], 'a refused file was scanned on this thread');
    assert.ok(!files.has('Kosmos/workers/ada/CLAUDE.md'));
    assert.match(files.get('Kosmos/LEFT-OUT.txt').toString(), /workers\/ada\/CLAUDE\.md: it could not be checked$/m);
  } finally { w.done(); }
});

test('#10088: the roots go through the backup\'s own check first: a repeated or nested root refuses the export, said', async () => {
  const w = world();
  try {
    const tick = Object.assign({}, require('./backuptick'));
    const real = tick.rootsFor;
    tick.rootsFor = (input) => { const r = real(input); return { roots: r.roots.concat([Object.assign({}, r.roots[0], { name: r.roots[0].name + '/x' })]), left: r.left }; };
    const c = await dataexport.summary(w.input, { backuptick: tick });
    assert.equal(c.ok, false);
    assert.match(c.because, /repeats or contains another root/);
    assert.equal((await dataexport.summary(w.input)).ok, true, 'CONTROL: the same world with its own roots');
  } finally { w.done(); }
});

/* kosmos#10157 cl-3: a stand-in git that answers only when released, and records which checkout each call was for. */
function heldGit() {
  let release;
  const gate = new Promise((r) => { release = r; });
  const asked = [];
  const opened = [];
  const deps = { platform: 'linux', whichGit: () => '/stand-in/git', unsafeToOpen: (gitDir) => { opened.push(path.basename(path.dirname(gitDir))); return null; },
    run: async (gitDir) => { asked.push(path.basename(path.dirname(gitDir))); await gate; return { out: undefined, failed: true }; } };
  return { deps, asked, opened, release };
}
function twoCheckouts(w) {
  for (const n of ['one', 'two']) fs.mkdirSync(path.join(w.input.projectsDir, 'garden', n, '.git'), { recursive: true });
}

test('#10157 cl-3: the summary hands over its walk before the repositories check ends (a click\'s look waits for the walk only)', async () => {
  const w = world();
  try {
    twoCheckouts(w);
    const g = heldGit();
    let walked = null;
    const p = dataexport.summary(w.input, { onWalked: (s) => { walked = s; }, repohistory: g.deps });
    for (let i = 0; i < 200 && !g.asked.length; i++) await new Promise((r) => setTimeout(r, 5));
    assert.ok(g.asked.length, 'CONTROL: the repositories check began');
    assert.ok(walked && walked.ok && walked.repos === null, 'the walk was not handed over while git was still running');
    g.release();
    const s = await p;
    assert.ok(s.repos && s.repos.repos.length === 2, 'the full summary still carries the repositories');
  } finally { w.done(); }
});

test('#10157 cl-3: a download that fails stops the repositories check it started; one that runs on checks every checkout (CONTROL)', async () => {
  const w = world();
  try {
    twoCheckouts(w);
    const g = heldGit();
    await assert.rejects(dataexport.writeExport(w.input, async () => { throw new Error('the client went away'); }, { repohistory: g.deps }), /went away/);
    g.release();
    // Wait for the check to reach the second checkout (cl-8: not a fixed sleep), then let its next steps run: from
    // there to git is promise steps only, which all finish before a timer fires.
    for (let i = 0; i < 400 && !g.opened.includes('two'); i++) await new Promise((r) => setTimeout(r, 5));
    assert.ok(g.opened.includes('two'), 'CONTROL: the check reached the second checkout');
    await new Promise((r) => setImmediate(r));
    assert.deepStrictEqual(g.asked, ['one'], 'the check went on to the next checkout after the download failed');
    const c = heldGit();
    c.release();
    await zipOf(w.input, { repohistory: c.deps });
    assert.deepStrictEqual(c.asked.sort(), ['one', 'two'], 'CONTROL: a download that runs on checks both');
  } finally { w.done(); }
});

test('#10157 cl-7: the page summary carries no branch names (LEFT-OUT.txt masks them); the zip still lists them (CONTROL)', async () => {
  const w = world();
  try {
    fs.mkdirSync(path.join(w.input.projectsDir, 'garden', 'one', '.git'), { recursive: true });
    const deps = { repohistory: { platform: 'linux', whichGit: () => '/stand-in/git', unsafeToOpen: () => null,
      run: async (gitDir, args) => ({ out: args[0] === 'rev-parse' ? gitDir + '\n' : args[0] === 'remote' ? 'origin\n' : args[0] === 'for-each-ref' ? 'refs/heads/secret-branch-name\n' : '2\n' }) } };
    const s = await dataexport.summary(w.input, deps);
    assert.equal(s.repos.repos.length, 1, 'CONTROL: the checkout is in the summary');
    assert.ok(!JSON.stringify(s).includes('secret-branch-name'), 'a branch name reached the page summary');
    const { files } = await zipOf(w.input, deps);
    assert.ok(files.get('Kosmos/LEFT-OUT.txt').toString().includes('secret-branch-name'), 'CONTROL: the zip names the branch');
  } finally { w.done(); }
});

test('#10157 cl-18: the page summary says whether nothing could be checked, so the page never overstates a partial check', async () => {
  const w = world();
  try {
    fs.mkdirSync(path.join(w.input.projectsDir, 'garden', 'one', '.git'), { recursive: true });
    const none = await dataexport.summary(w.input, { repohistory: { platform: 'linux', whichGit: () => null } });
    assert.equal(none.repos.noneChecked, true, 'git missing: nothing was checked');
    const deps = { repohistory: { platform: 'linux', whichGit: () => '/stand-in/git', unsafeToOpen: () => null,
      run: async (gitDir, args) => ({ out: args[0] === 'rev-parse' ? gitDir + '\n' : args[0] === 'remote' ? 'origin\n' : args[0] === 'for-each-ref' ? '' : '0\n' }) } };
    const some = await dataexport.summary(w.input, deps);
    assert.equal(some.repos.noneChecked, false, 'CONTROL: a checked folder is not "nothing checked"');
  } finally { w.done(); }
});

test('kosmos#10780: an office file goes to the worker at any size, since its parts are opened and scanned (CONTROL: a small text file stays here)', async () => {
  const w = world();
  try {
    fs.writeFileSync(path.join(w.input.agents[0].dir, 'tiny.docx'), Buffer.from('PK\u0003\u0004 not much'));
    const stamp = stubWorker(w.root, "parentPort.on('message', (m) => parentPort.postMessage({ id: m.id, ok: true, action: 'store', data: Buffer.from('OFF'), redacted: [] }));");
    const { files } = await zipOf(w.input, { offThreadBytes: 1e9, scanWorkerFile: stamp });
    assert.equal(files.get('Kosmos/workers/ada/tiny.docx').toString(), 'OFF');
    assert.notEqual(files.get('Kosmos/workers/ada/CLAUDE.md').toString(), 'OFF', 'CONTROL: a small text file is scanned on this thread');
  } finally { w.done(); }
});

test('kosmos#10780 review 1: a PDF under another name goes to the worker too, chosen by its bytes (CONTROL: a small text file stays here)', async () => {
  const w = world();
  try {
    fs.writeFileSync(path.join(w.input.agents[0].dir, 'scan.dat'), Buffer.from('%PDF-1.7\nnot much'));
    const stamp = stubWorker(w.root, "parentPort.on('message', (m) => parentPort.postMessage({ id: m.id, ok: true, action: 'store', data: Buffer.from('OFF'), redacted: [] }));");
    const { files } = await zipOf(w.input, { offThreadBytes: 1e9, scanWorkerFile: stamp });
    assert.equal(files.get('Kosmos/workers/ada/scan.dat').toString(), 'OFF');
    assert.notEqual(files.get('Kosmos/workers/ada/CLAUDE.md').toString(), 'OFF', 'CONTROL: a small text file is scanned on this thread');
  } finally { w.done(); }
});
