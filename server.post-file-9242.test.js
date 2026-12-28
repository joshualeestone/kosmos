'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9242: `kosmos post <project> --file <path>` attaches one of the agent's own files to its room post. The checks are
 * the same as `kosmos reply --file`'s (engine/replyfile.js: the Files folder or a project the agent is on, the size caps,
 * the daily total). The copy is kept as the ROOM's attachment (scope 'project', owner the project), so the room draws and
 * serves it as a person's upload there (#358, #7062). These arms drive the real POST /api/post.
 *
 * Every refusal arm asserts that nothing was posted and no stored copy was left anywhere.
 *
 * Sandbox as server.reply-file-6726.test.js (whose harness this follows): the data, workers and projects roots are temp
 * folders set BEFORE server.js is required.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-9242-')));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const { start, server, boardAuthState } = require('./server');
const fleet = require('./test-support/fleet');
const messages = require('./engine/messages');
const attachments = require('./engine/attachments');
const dmfiles = require('./engine/dmfiles');
const projects = require('./engine/projects');
const replyfile = require('./engine/replyfile');
const sendertoken = require('./engine/sendertoken');

const TOK = 'BOARDTOKEN_9242_0123456789abcdef';
const WHO = 'leo';
let LEO_TOKEN = '';
let base;
let FILES;
let OUTSIDE;
let ROOMDIR;
let SIDEDIR;

test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  boardAuthState.on = true;
  boardAuthState.token = TOK;
  const minted = sendertoken.mint(WHO);
  assert.ok(minted.ok, JSON.stringify(minted));
  LEO_TOKEN = minted.token;
  FILES = dmfiles.filesDir(WHO);
  assert.ok(FILES && FILES.startsWith(SANDBOX + path.sep), 'the Files folder must be inside the sandbox: ' + FILES);
  fs.mkdirSync(FILES, { recursive: true });
  OUTSIDE = path.join(SANDBOX, 'outside');
  fs.mkdirSync(OUTSIDE, { recursive: true });
  projects.readAll();
  ROOMDIR = path.join(SANDBOX, 'room');
  SIDEDIR = path.join(SANDBOX, 'side');
  fs.mkdirSync(ROOMDIR, { recursive: true });
  fs.mkdirSync(SIDEDIR, { recursive: true });
  projects.writeAll([
    { id: 'room-9242', name: 'Room', folder: ROOMDIR, agents: [WHO, 'mara'], createdAt: new Date().toISOString() },
    { id: 'other-9242', name: 'Other', agents: ['mara'], createdAt: new Date().toISOString() },
    // leo is on this one too, but it is not the room being posted into (review 3)
    { id: 'side-9242', name: 'Side', folder: SIDEDIR, agents: [WHO], createdAt: new Date().toISOString() },
  ]);
});
test.after(() => { try { server.close(); } catch { /* closed */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

function withLeo(fn) {
  const board = fleet.install([fleet.agent('leo', { state: 'idle' }), fleet.agent('mara', { state: 'idle' })]);
  messages.setRunner((pane) => ({ ok: true, session: pane === '%9' ? 'mara-discord' : 'leo-discord' }));
  return Promise.resolve().then(() => fn(board)).finally(() => { messages.setRunner(null); board.restore(); });
}
async function post(body, { token = true } = {}) {
  const res = await fetch(base + '/api/post', {
    method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { 'x-kosmos-agent-token': LEO_TOKEN } : { 'x-kosmos-board-token': TOK }) },
    body: JSON.stringify({ from_pane: '%3', new_post: true, ...body }),
  });
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* left {} */ }
  return { code: res.status, json, text };
}
const roomRows = (project) => (messages.record().rows || []).filter((r) => r && r.project === project && r.kind === 'post');
const storedCount = () => {
  let n = 0;
  for (const scope of ['agent', 'project']) {
    let owners = [];
    try { owners = fs.readdirSync(path.join(attachments.ROOT, scope)); } catch { continue; }
    for (const o of owners) { try { n += fs.readdirSync(path.join(attachments.ROOT, scope, o)).length; } catch { /* none */ } }
  }
  return n;
};
function write(p, bytes) { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, bytes); return p; }

async function refused(body, because, opts) {
  const before = roomRows('room-9242').length + roomRows('other-9242').length;
  const copies = storedCount();
  const r = await post(body, opts);
  assert.equal(r.code, 200, r.text);
  assert.equal(r.json.delivery && r.json.delivery.state, 'could_not', 'DANGEROUS: it was posted: ' + r.text);
  assert.match(String(r.json.delivery.because), because, r.text);
  assert.equal(roomRows('room-9242').length + roomRows('other-9242').length, before, 'a refused post wrote a row');
  assert.equal(storedCount(), copies, 'a refused post left a stored copy');
}

test('#9242: a file from the Files folder arrives on the room post as the room\'s attachment and downloads byte for byte', () => withLeo(async () => {
  const bytes = Buffer.from(Array.from({ length: 200 * 1024 }, (_, i) => (i * 17 + 3) & 0xff));
  const src = write(path.join(FILES, 'design-sample.pdf'), bytes);
  const r = await post({ project: 'room-9242', text: 'Here is the design sample', file: src });
  assert.ok(r.json.delivery && r.json.delivery.id, 'not posted: ' + r.text);
  const row = roomRows('room-9242').find((x) => x.id === r.json.delivery.id);
  assert.ok(row, 'no room row for the post');
  const a = (row.attachments && row.attachments[0]) || row.attachment;
  assert.ok(a && typeof a.id === 'string', 'the row carries no attachment: ' + JSON.stringify(row));
  assert.equal(a.name, 'design-sample.pdf');
  /* kosmos#10699: a one-file post answers exactly as before, ending in the delivery: an older Mac command reads its notes
     from the end of the answer. */
  assert.match(r.text, /^\{"delivery":\{.*\}\}$/, r.text);
  const rec = attachments.read(a.id);
  assert.equal(rec.scope, 'project', 'kept as the room\'s attachment, as a person\'s upload is');
  assert.equal(rec.owner, 'room-9242');
  assert.equal(rec.by, 'agent');
  assert.equal(rec.from, WHO, 'the copy names the agent that sent it (its daily total)');
  const dl = await fetch(base + '/api/attachment/' + a.id, { headers: { 'x-kosmos-board-token': TOK } });
  assert.equal(dl.status, 200);
  assert.ok(Buffer.from(await dl.arrayBuffer()).equals(bytes), 'the download is not the file, byte for byte');
  // A copy: changing the original afterwards does not change what was posted.
  fs.writeFileSync(src, 'changed');
  const again = await fetch(base + '/api/attachment/' + a.id, { headers: { 'x-kosmos-board-token': TOK } });
  assert.ok(Buffer.from(await again.arrayBuffer()).equals(bytes));
}));

test('#9242: with no words the file\'s name is the post', () => withLeo(async () => {
  const src = write(path.join(FILES, 'notes.md'), '# notes\n');
  const r = await post({ project: 'room-9242', text: '', file: src });
  assert.ok(r.json.delivery && r.json.delivery.id, r.text);
  const row = roomRows('room-9242').find((x) => x.id === r.json.delivery.id);
  assert.equal(row.text, 'notes.md');
}));

test('#9242: refused, with nothing posted and no copy left: no agent token, not on the project, a file that is not the agent\'s, a missing file', () => withLeo(async () => {
  const src = write(path.join(FILES, 'ok.txt'), 'fine');
  await refused({ project: 'room-9242', text: 'x', file: src }, /only by an agent Kosmos started with its own agent token/, { token: false });
  await refused({ project: 'other-9242', text: 'x', file: src }, /you are not on that project, so nothing was posted and no file was taken/);
  await refused({ project: 'room-9242', text: 'x', file: write(path.join(OUTSIDE, 'secret.txt'), 'no') }, /so nothing was posted\. To attach it, copy it into your Files folder first: mkdir -p '.*' && cp '.*'.*\(it replaces a file of the same name there\) and attach the copy, .*\/Files\/secret\.txt\.$/);   // kosmos#11958: ends with what to do
  await refused({ project: 'room-9242', text: 'x', file: path.join(FILES, 'nope.txt') }, /there is no file at .*so nothing was posted/);
  await refused({ project: 'no-such-room', text: 'x', file: src }, /there is no project by that name/);
  // CONTROL: the same file to the right room from leo's own token is posted (so the refusals above are the checks').
  const ok = await post({ project: 'room-9242', text: 'x', file: src });
  assert.ok(ok.json.delivery && ok.json.delivery.id, ok.text);
}));

test('#9242: a file shape that is not a path is a 400; a post without a file is unchanged', () => withLeo(async () => {
  const bad = await post({ project: 'room-9242', text: 'x', file: 42 });
  assert.equal(bad.code, 400);
  const plain = await post({ project: 'room-9242', text: 'a plain post' });
  assert.ok(plain.json.delivery && plain.json.delivery.id, plain.text);
  const row = roomRows('room-9242').find((x) => x.id === plain.json.delivery.id);
  assert.equal(row.attachment, undefined);
}));

test('#9242: a room post\'s copy counts against the agent\'s daily total, and still does after the ledger is read from disk again (a restart)', () => withLeo(async () => {
  const before = replyfile.allowance(WHO).used;
  const src = write(path.join(FILES, 'big.bin'), Buffer.alloc(64 * 1024, 7));
  const r = await post({ project: 'room-9242', text: 'big', file: src });
  assert.ok(r.json.delivery && r.json.delivery.id, r.text);
  assert.equal(replyfile.allowance(WHO).used, before + 64 * 1024);
  replyfile.seed();   // what a board restart does: the ledger is read back from the store
  assert.ok(replyfile.allowance(WHO).used >= 64 * 1024, 'after a restart the room post\'s copy no longer counted: ' + replyfile.allowance(WHO).used);
}));

test('#9242 review 1: refused AFTER the copy (a citation naming no post): no copy left, and the daily total is not charged', () => withLeo(async () => {
  const src = write(path.join(FILES, 'cited.txt'), Buffer.alloc(1000, 1));
  const copies = storedCount();
  const total = replyfile.allowance(WHO).used;
  const r = await post({ project: 'room-9242', text: 'answering', file: src, in_reply_to: 'm999999', new_post: false });
  assert.equal(r.json.delivery && r.json.delivery.state, 'could_not', r.text);
  assert.equal(storedCount(), copies, 'the refused post left its copy');
  assert.equal(replyfile.allowance(WHO).used, total, 'the refused post was charged against the daily total');
}));

test('#9242 review 1: a corrected file posted again is a new post; the same file again folds and its extra copy is taken back', () => withLeo(async () => {
  const src = write(path.join(FILES, 'report.txt'), 'version one');
  const first = await post({ project: 'room-9242', text: '', file: src });
  assert.ok(first.json.delivery && first.json.delivery.id, first.text);
  fs.writeFileSync(src, 'version two, longer');
  const fixed = await post({ project: 'room-9242', text: '', file: src });
  assert.ok(fixed.json.delivery && fixed.json.delivery.id, fixed.text);
  assert.notEqual(fixed.json.delivery.id, first.json.delivery.id, 'the corrected file was folded into the first post, so the room kept the old one');
  assert.notEqual(fixed.json.delivery.duplicate, true);
  // The same file again (a retry after a cut reply): folded, and no second copy is left behind or charged.
  const copies = storedCount();
  const total = replyfile.allowance(WHO).used;
  const again = await post({ project: 'room-9242', text: '', file: src });
  assert.equal(again.json.delivery.duplicate, true, again.text);
  assert.equal(again.json.delivery.id, fixed.json.delivery.id);
  assert.equal(storedCount(), copies, 'the folded repeat left an orphan copy');
  assert.equal(replyfile.allowance(WHO).used, total, 'the folded repeat was charged');
}));

test('#9242 review 2: two identical posts of the same file at once leave exactly one copy, charged once, whichever path folds them', () => withLeo(async () => {
  const src = write(path.join(FILES, 'twice.txt'), 'the same bytes, sent twice at once');
  const copies = storedCount();
  const total = replyfile.allowance(WHO).used;
  const [a, b] = await Promise.all([post({ project: 'room-9242', text: 'at once', file: src }), post({ project: 'room-9242', text: 'at once', file: src })]);
  assert.ok(a.json.delivery && a.json.delivery.id && b.json.delivery && b.json.delivery.id, a.text + ' / ' + b.text);
  assert.equal(a.json.delivery.id, b.json.delivery.id, 'the two were not folded into one post');
  assert.equal(storedCount(), copies + 1, 'a copy no post carries was left behind');
  assert.equal(replyfile.allowance(WHO).used, total + fs.statSync(src).size, 'the daily total was charged other than once');
}));

test('#9242 review 3: a room post attaches from the room\'s own project folder, never from another of the agent\'s projects (a reply still may)', () => withLeo(async () => {
  const inRoom = write(path.join(ROOMDIR, 'mockup.png'), Buffer.alloc(2048, 9));
  const ok = await post({ project: 'room-9242', text: 'the mockup', file: inRoom });
  assert.ok(ok.json.delivery && ok.json.delivery.id, ok.text);
  const inSide = write(path.join(SIDEDIR, 'private-plan.md'), '# not for this room\n');
  await refused({ project: 'room-9242', text: 'x', file: inSide }, /another of your projects, and a message to a project can attach only from your Files folder or that project's own folder/);
  // CONTROL: reply --file's own rule is unchanged: the same file goes to the person.
  const asReply = replyfile.attach(WHO, inSide, {});
  assert.equal(asReply.ok, true, JSON.stringify(asReply));
  replyfile.discard(asReply.rec);
}));

/* kosmos#10699: several files in one room post. `files` carries the list (`file` is the first, what an older board reads). */
test('kosmos#10699: two files arrive on ONE room post, in order, and the answer names both after the delivery', () => withLeo(async () => {
  const a = write(path.join(FILES, 'p1.png'), Buffer.from('first'));
  const b = write(path.join(ROOMDIR, 'p2.txt'), Buffer.from('second'));
  const before = roomRows('room-9242').length;
  const r = await post({ project: 'room-9242', text: 'these two', file: a, files: [a, b] });
  assert.ok(r.json.delivery && r.json.delivery.id, 'not posted: ' + r.text);
  assert.equal(roomRows('room-9242').length, before + 1, 'two files made more than one post');
  const row = roomRows('room-9242').find((x) => x.id === r.json.delivery.id);
  assert.deepEqual(row.attachments.map((x) => x.name), ['p1.png', 'p2.txt']);
  assert.deepEqual(r.json.attachedAll, ['p1.png', 'p2.txt']);
  /* The Mac command lifts attachedAll off the END of the answer before its end-anchored reads (install/kosmos). */
  assert.match(r.text, /^\{"delivery":\{.*\},"attachedAll":\["p1\.png","p2\.txt"\]\}$/);
  for (const x of row.attachments) {
    const dl = await fetch(base + '/api/attachment/' + x.id, { headers: { 'x-kosmos-board-token': TOK } });
    assert.equal(dl.status, 200, x.name);
  }
}));

test('kosmos#10699: with no words the post is named after every file', () => withLeo(async () => {
  const a = write(path.join(FILES, 'n1.md'), 'a');
  const b = write(path.join(FILES, 'n2.md'), 'b');
  const r = await post({ project: 'room-9242', text: '', files: [a, b] });
  assert.ok(r.json.delivery && r.json.delivery.id, r.text);
  assert.equal(roomRows('room-9242').find((x) => x.id === r.json.delivery.id).text, 'n1.md, n2.md');
}));

test('kosmos#10699: one refused file posts nothing and keeps no copy of the others; a bad list is a 400', () => withLeo(async () => {
  const ok = write(path.join(FILES, 'okay.txt'), 'fine');
  await refused({ project: 'room-9242', text: 'x', files: [ok, write(path.join(OUTSIDE, 'theirs.txt'), 'no')] }, /^theirs\.txt: .*, so nothing was posted\. To attach it, copy it into your Files folder first: mkdir -p '.*' && cp '.*'.*\(it replaces a file of the same name there\) and attach the copy, .*\/Files\/theirs\.txt\.$/);
  await refused({ project: 'room-9242', text: 'x', files: [ok, path.join(SIDEDIR, 'side.txt')] }, /^side\.txt: /);
  const copies = storedCount();
  for (const files of [[ok, ok], [], 'okay.txt']) {
    const r = await post({ project: 'room-9242', text: 'x', files });
    assert.equal(r.code, 400, JSON.stringify(files) + ' ' + r.text);
  }
  assert.equal(storedCount(), copies);
}));

test('kosmos#10699: a --check with several files copies none and answers no list', () => withLeo(async () => {
  const a = write(path.join(FILES, 'c1.txt'), 'a');
  const b = write(path.join(FILES, 'c2.txt'), 'b');
  const copies = storedCount();
  const r = await post({ project: 'room-9242', text: '', files: [a, b], check: true });
  assert.equal(storedCount(), copies, 'a check copied a file');
  assert.equal(r.json.attachedAll, undefined, r.text);
}));

/* Measured: the second post folds as a duplicate before the row check, so this does NOT reach the case where a row holds
   only some of a post's copies (no route to that was found); it pins that folding keeps both files and loses no download. */
test('kosmos#10699: two identical two-file posts at once leave exactly two copies, both downloadable, and one answer lists them', () => withLeo(async () => {
  const a = write(path.join(FILES, 'pair-a.txt'), 'pair a');
  const b = write(path.join(FILES, 'pair-b.txt'), 'pair b');
  const copies = storedCount();
  const send = () => post({ project: 'room-9242', text: 'pair at once', files: [a, b] });
  const [x, y] = await Promise.all([send(), send()]);
  assert.ok(x.json.delivery && x.json.delivery.id && y.json.delivery && y.json.delivery.id, x.text + ' / ' + y.text);
  assert.equal(x.json.delivery.id, y.json.delivery.id, 'the two were not folded into one post');
  assert.equal(storedCount(), copies + 2, 'copies no post carries were left, or the post\'s own were taken back');
  const row = roomRows('room-9242').find((r) => r.id === x.json.delivery.id);
  for (const att of row.attachments) {
    const dl = await fetch(base + '/api/attachment/' + att.id, { headers: { 'x-kosmos-board-token': TOK } });
    assert.equal(dl.status, 200, 'a file the post points at was taken back: ' + att.name);
  }
  const listed = [x, y].filter((r) => Array.isArray(r.json.attachedAll));
  assert.equal(listed.length, 1, 'both answers (or neither) said all the files went: ' + x.text + ' / ' + y.text);
}));
