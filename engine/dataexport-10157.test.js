'use strict';
/* kosmos#10157 slice 1: "Download my Kosmos" keeps compressed files from an agent's Files folder and from project
   folders, byte for byte, where the board's Files pages already hand them out unscanned. Everywhere else, and for any
   name a credential rule refuses, a compressed file stays out. Each test has its control beside it: the same bytes one
   place over are left out, so a test that passed because nothing is ever left out would fail. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
require('../test-support/tmpscope');   // #9104: before anything that is not a Node builtin
const dataexport = require('./dataexport');
const backupscan = require('./backupscan');

const KEY = 'sk-ant-api03-' + 'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0';
// A zip's first bytes (backupscan.compressed reads the magic), then anything.
const ZIP = Buffer.concat([Buffer.from('504b0304', 'hex'), Buffer.from('a stored archive body \x00\x01\x02', 'latin1')]);
const PDF = Buffer.from('%PDF-1.7\n1 0 obj << /Filter /FlateDecode /Length 4 >> stream\nx\x9c\x03\x00endstream\n', 'latin1');

function unzip(buf) {
  let e = buf.length - 22;
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e -= 1;
  assert.ok(e >= 0, 'no end record: the zip is cut');
  const count = buf.readUInt16LE(e + 10);
  let at = buf.readUInt32LE(e + 16);
  const out = new Map();
  for (let i = 0; i < count; i++) {
    const size = buf.readUInt32LE(at + 24);
    const crc = buf.readUInt32LE(at + 16) >>> 0;
    const nlen = buf.readUInt16LE(at + 28), xlen = buf.readUInt16LE(at + 30), clen = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nlen).toString('utf8');
    const lnlen = buf.readUInt16LE(local + 26), lxlen = buf.readUInt16LE(local + 28);
    const data = buf.subarray(local + 30 + lnlen + lxlen, local + 30 + lnlen + lxlen + size);
    assert.strictEqual(zlib.crc32(data) >>> 0, crc, `the CRC of ${name}`);
    out.set(name, data);
    at += 46 + nlen + xlen + clen;
  }
  return out;
}

function put(root, rel, data) {
  const at = path.join(root, rel);
  fs.mkdirSync(path.dirname(at), { recursive: true });
  fs.writeFileSync(at, data);
}

function world(files) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dataexport-10157-')));
  const workers = path.join(root, 'workers');
  const agent = path.join(workers, 'ada');
  const projects = path.join(root, 'projects');
  const shed = path.join(root, 'shed');
  fs.mkdirSync(path.join(agent, 'Files'), { recursive: true });
  fs.mkdirSync(path.join(projects, 'garden'), { recursive: true });
  fs.mkdirSync(shed, { recursive: true });
  put(agent, 'CLAUDE.md', '# Ada\n');
  for (const [rel, data] of Object.entries(files || {})) put(root, rel, data);
  const input = { workersDir: workers, projectsDir: projects, agents: [{ id: 'ada', dir: agent }],
    projects: [{ slug: 'garden', folder: path.join(projects, 'garden') }, { slug: 'shed', folder: shed }], sessions: () => [], protect: [] };
  return { root, input, done: () => fs.rmSync(root, { recursive: true, force: true }) };
}

async function zipOf(input, deps) {
  const parts = [];
  const res = await dataexport.writeExport(input, async (b) => { parts.push(Buffer.from(b)); }, deps);
  const files = unzip(Buffer.concat(parts));
  return { res, files, left: files.get('Kosmos/LEFT-OUT.txt').toString() };
}

test('#10157: a zip in an agent\'s Files is kept byte for byte and named as kept; the same zip beside Files is left out', async () => {
  const w = world({ 'workers/ada/Files/photos.zip': ZIP, 'workers/ada/photos.zip': ZIP });
  try {
    const { res, files, left } = await zipOf(w.input);
    assert.deepStrictEqual(files.get('Kosmos/workers/ada/Files/photos.zip'), ZIP, 'kept as it is');
    assert.ok(!files.has('Kosmos/workers/ada/photos.zip'), 'CONTROL: outside Files a zip is still left out');
    assert.strictEqual(res.keptAsIs, 1);
    assert.match(left, /Compressed files kept as they are[^]*\n {2}workers\/ada\/Files\/photos\.zip\n/);
    assert.match(left, /Files left out:[^]*workers\/ada\/photos\.zip: compressed container/);
  } finally { w.done(); }
});

test('#10157: project folders keep compressed files too (the projects folder and a project elsewhere), a PDF by its bytes', async () => {
  const w = world({ 'projects/garden/plan.docx': ZIP, 'shed/notes.pdf': PDF, 'workers/ada/notes.pdf': PDF });
  try {
    const { files } = await zipOf(w.input);
    assert.deepStrictEqual(files.get('Kosmos/projects/garden/plan.docx'), ZIP);
    assert.deepStrictEqual(files.get('Kosmos/elsewhere/shed/notes.pdf'), PDF);
    assert.ok(!files.has('Kosmos/workers/ada/notes.pdf'), 'CONTROL: the same PDF in the agent\'s own folder is left out');
  } finally { w.done(); }
});

test('#10157: a name ending .zip that holds TEXT is never carried unscanned; the key never leaves', async () => {
  const w = world({ 'workers/ada/Files/keys.zip': `the key is ${KEY}\n`, 'workers/ada/Files/real.zip': ZIP });
  try {
    const { files, left } = await zipOf(w.input);
    assert.ok(files.has('Kosmos/workers/ada/Files/real.zip'), 'CONTROL: a real zip beside it is kept');
    assert.ok(!files.has('Kosmos/workers/ada/Files/keys.zip'), 'the text is left out by the name rule');
    for (const [name, data] of files) assert.ok(!data.toString('latin1').includes(KEY), `no key in ${name}`);
    assert.match(left, /workers\/ada\/Files\/keys\.zip: compressed container/);
  } finally { w.done(); }
});

test('#10157: every credential name rule still applies in Files (a secrets folder, a temp copy of an ssh key)', async () => {
  const w = world({ 'workers/ada/Files/secrets/vault.zip': ZIP, 'workers/ada/Files/id_rsa.zip.tmp': ZIP, 'workers/ada/Files/ok.zip': ZIP });
  try {
    const { files } = await zipOf(w.input);
    assert.ok(files.has('Kosmos/workers/ada/Files/ok.zip'), 'CONTROL: an ordinary zip there is kept');
    assert.ok(!files.has('Kosmos/workers/ada/Files/secrets/vault.zip'), 'a secrets folder stays out');
    assert.ok(!files.has('Kosmos/workers/ada/Files/id_rsa.zip.tmp'), 'a temp copy named around an ssh key stays out');
    // Unit level too, so the waiver's scope is pinned apart from whatever the snapshot lists.
    assert.strictEqual(backupscan.pathDecision('a/secrets/vault.zip', { compressedOk: true }).include, false);
    assert.strictEqual(backupscan.pathDecision('a/b.env', { compressedOk: true }).include, false);
    assert.strictEqual(backupscan.pathDecision('a/photos.zip', { compressedOk: true }).include, true);
    assert.strictEqual(backupscan.pathDecision('a/photos.zip').include, false, 'CONTROL: without the option the name rule stands');
  } finally { w.done(); }
});

test('#10157: only what a Files page shows: depth, scratch names and skipped folders as the pages judge them', () => {
  const on = (rel) => dataexport.onAFilesPage(rel, undefined, { projects: new Set(['garden']), agents: new Set(['ada']) });
  assert.strictEqual(on('projects/garden/a/b/c/x.zip'), true, 'three folders under a project is listed');
  assert.strictEqual(on('projects/garden/a/b/c/d/x.zip'), false, 'four is past LIST_MAX_DEPTH');
  assert.strictEqual(on('workers/ada/Files/1/2/3/4/5/6/7/8/x.zip'), true, 'eight under Files is browsed');
  assert.strictEqual(on('workers/ada/Files/1/2/3/4/5/6/7/8/9/x.zip'), false, 'nine is past AGENT_BROWSE_DEPTH');
  assert.strictEqual(on('agents/ada/Files/x.zip'), true, 'an agent folder outside workers has its Files too');
  assert.strictEqual(on('projects/garden/node_modules/x.zip'), false, 'a skipped folder');
  assert.strictEqual(on('projects/garden/~$x.docx'), false, 'an Office owner file');
  assert.strictEqual(on('projects/.hidden/x.zip'), false, 'a dot-named project');
  assert.strictEqual(on('projects/loose/x.zip'), false, 'a folder Kosmos records no project in');
  assert.strictEqual(dataexport.onAFilesPage('projects/garden/x.zip'), false, 'with no recorded list, nothing under projects/ counts');
  assert.strictEqual(on('workers/ada/x.zip'), false, 'an agent folder is not its Files');
  assert.strictEqual(on('workers/ada/Files'), false);
  assert.strictEqual(on('workers/Files/x.zip'), false, 'Files must be one level under the agent');
  assert.strictEqual(on('workers/stray/Files/x.zip'), false, 'a folder Kosmos records no agent in');
  assert.strictEqual(on('elsewhere/shed/x.zip'), true);
  assert.strictEqual(on('workers/.x/Files/a.zip'), false, 'a dot-named agent folder is not listed either');
  assert.strictEqual(dataexport.onAFilesPage('workers/ada/Files/x.zip'), false, 'with no recorded list, nothing under workers/ counts');
  assert.strictEqual(on('sessions/ada/x.zip'), false, 'transcripts are not a Files page');
});

test('#10157: a project folder four deep keeps the zip three deep and leaves the one four deep (end to end)', async () => {
  const w = world({ 'projects/garden/a/b/c/in.zip': ZIP, 'projects/garden/a/b/c/d/out.zip': ZIP });
  try {
    const { files } = await zipOf(w.input);
    assert.ok(files.has('Kosmos/projects/garden/a/b/c/in.zip'));
    assert.ok(!files.has('Kosmos/projects/garden/a/b/c/d/out.zip'));
  } finally { w.done(); }
});

test('#10157: the Files depth is the board\'s own (server.js AGENT_BROWSE_DEPTH)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const m = src.match(/const AGENT_BROWSE_DEPTH = (\d+);/);
  assert.ok(m, 'server.js names AGENT_BROWSE_DEPTH');
  assert.strictEqual(dataexport.FILES_BROWSE_DEPTH, Number(m[1]));
});

test('#10157: the page\'s summary no longer says Files and project compressed files are left out', async () => {
  const w = world({});
  try {
    const s = await dataexport.summary(w.input);
    assert.ok(s.ok);
    assert.match(s.notCounted, /outside Files and project folders/);
  } finally { w.done(); }
});

test('#10157: the weekly backup is unchanged: the same Files zip is still left out of a snapshot listing', async () => {
  const w = world({ 'workers/ada/Files/photos.zip': ZIP });
  try {
    const snap = require('./backupsnapshot');
    const roots = snap.rootsOf({ roots: [{ name: 'workers', path: path.join(w.root, 'workers') }] });
    assert.notStrictEqual(typeof roots, 'string');
    const plain = await snap.listRoots(roots, fs, null);
    assert.ok(!plain.files.some((f) => f.path === 'workers/ada/Files/photos.zip'), 'no waiver: left out');
    assert.ok(plain.skipped.some((x) => x.path === 'workers/ada/Files/photos.zip'), 'and said');
    const waived = await snap.listRoots(roots, fs, null, { compressedOk: (p) => p === 'workers/ada/Files/photos.zip' });
    assert.ok(waived.files.some((f) => f.path === 'workers/ada/Files/photos.zip' && f.compressedOk === true), 'CONTROL: the waiver lists it');
  } finally { w.done(); }
});

test('#10157 accepted, pinned: bytes that START like a zip are kept unopened on a Files page, whatever follows', async () => {
  // The rule keys on backupscan.compressed, which reads the first bytes. The Files pages hand this file out unscanned
  // too, so this is the same exposure, said in LEFT-OUT.txt; a change to it should be a decision, so it fails here.
  const fake = Buffer.concat([Buffer.from('504b0304', 'hex'), Buffer.from(`the key is ${KEY}\n`)]);
  const w = world({ 'workers/ada/Files/notes.txt': fake, 'workers/ada/notes.txt': fake });
  try {
    const { files, left } = await zipOf(w.input);
    assert.deepStrictEqual(files.get('Kosmos/workers/ada/Files/notes.txt'), fake);
    assert.ok(!files.has('Kosmos/workers/ada/notes.txt'), 'CONTROL: outside Files it is left out');
    assert.match(left, /Compressed files kept as they are[^]*\n {2}workers\/ada\/Files\/notes\.txt\n/);
  } finally { w.done(); }
});

test('#10157: a folder in the projects folder that is no recorded project keeps the scan (end to end)', async () => {
  const w = world({ 'projects/loose/a.zip': ZIP, 'projects/garden/a.zip': ZIP });
  try {
    const { files } = await zipOf(w.input);
    assert.ok(files.has('Kosmos/projects/garden/a.zip'), 'CONTROL: the recorded project keeps it');
    assert.ok(!files.has('Kosmos/projects/loose/a.zip'), 'an unrecorded folder does not');
  } finally { w.done(); }
});

test('#10157: a kept name that is not ASCII still makes a zip whose sizes and offsets read back', async () => {
  const w = world({ 'workers/ada/Files/caf\u00e9 \u00fcber.zip': ZIP, 'workers/ada/Files/after.md': 'after\n' });
  try {
    const { files, left } = await zipOf(w.input);   // unzip checks every CRC against the recorded size and offset
    assert.deepStrictEqual(files.get('Kosmos/workers/ada/Files/caf\u00e9 \u00fcber.zip'), ZIP);
    assert.strictEqual(files.get('Kosmos/workers/ada/Files/after.md').toString(), 'after\n');
    assert.ok(left.includes('caf\u00e9 \u00fcber.zip'), 'named in LEFT-OUT.txt, which is read back whole');
  } finally { w.done(); }
});

test('#10157: a Files folder under workers that is no recorded agent\'s keeps the scan (end to end)', async () => {
  const w = world({ 'workers/stray/Files/a.zip': ZIP, 'workers/ada/Files/a.zip': ZIP });
  try {
    const { files } = await zipOf(w.input);
    assert.ok(files.has('Kosmos/workers/ada/Files/a.zip'), 'CONTROL: the recorded agent keeps it');
    assert.ok(!files.has('Kosmos/workers/stray/Files/a.zip'), 'a folder no agent is recorded in does not');
  } finally { w.done(); }
});

test('#10157 review 5: kept zips that would make the export too large are left out and named, not the export refused', async () => {
  const big = Buffer.concat([ZIP, Buffer.alloc(4096)]);
  const w = world({ 'workers/ada/Files/big.zip': big, 'workers/ada/Files/note.md': 'hello\n' });
  try {
    const maxBytes = 2048;   // room for the note, not for the zip
    const { files, left } = await zipOf(w.input, { maxBytes });
    assert.strictEqual(files.get('Kosmos/workers/ada/Files/note.md').toString(), 'hello\n');
    assert.ok(!files.has('Kosmos/workers/ada/Files/big.zip'));
    assert.match(left, /workers\/ada\/Files\/big\.zip: named as a compressed file; left out so the download fits/);
    const { files: roomy } = await zipOf(w.input, { maxBytes: 1 << 20 });
    assert.ok(roomy.has('Kosmos/workers/ada/Files/big.zip'), 'CONTROL: with room it is kept');
    const s = await dataexport.summary(w.input, { maxBytes });
    assert.strictEqual(s.tooLarge, null, 'the summary agrees it fits once the zip is left out');
    const room = await dataexport.summary(w.input, { maxBytes: 1 << 20 });
    assert.strictEqual(s.files, room.files - 1, 'and counts one file fewer: the zip');
    const tight = await dataexport.summary(w.input, { maxBytes: 64 });
    assert.match(String(tight.tooLarge), /more than/, 'CONTROL: the summary does read the limit it is given');
  } finally { w.done(); }
});

test('#10157 review 5: an export too large without the kept zips is still refused, as before', async () => {
  const w = world({ 'workers/ada/Files/big.zip': ZIP, 'workers/ada/Files/note.md': 'x'.repeat(4096) });
  try {
    await assert.rejects(zipOf(w.input, { maxBytes: 1024 }), /more than/);
  } finally { w.done(); }
});
