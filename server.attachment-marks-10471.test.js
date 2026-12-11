'use strict';
/*
 * kosmos#10471: a person marks part of an attached photo on the phone (a circle, an arrow) before sending. The phone
 * uploads the marked copy with `x-attachment-marks: <the original's id>`, and the agent's note names the marked copy
 * and the original in one bracket, marked first, so the agent knows which is which.
 *
 *   - The link is kept only for an image of the same project or agent; anything else is kept as a plain file (the
 *     upload is never refused for it): a bad id, an id of another owner, an id that is not an image, no such id.
 *   - The note: the pair in one bracket, the original not named twice; a marked copy sent without its original names
 *     the original by name; a message with no marked copy is as before (the control).
 *
 *   node --test server.attachment-marks-10471.test.js
 */
require('./test-support/tmpscope');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { test } = require('node:test');
const assert = require('node:assert');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-attach-marks-'));
process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-attach-marks-home-'));
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-attach-marks-proj-'));
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-attach-marks-work-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-attach-marks-launch-'));

const { start, server } = require('./server');
const attachments = require('./engine/attachments');
const projects = require('./engine/projects');

let project = null;
let other = null;
test.before(async () => {
  await start(0);
  project = projects.create({ name: 'Marks Check' });
  other = projects.create({ name: 'Marks Other' });
});
test.after(() => { try { server.closeAllConnections(); server.close(); } catch { /* best effort */ } });

// A real 1x1 PNG: small, so no smaller copy is made, and an image by its type.
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000' +
  '1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');

function put(owner, name, type, body, extra) {
  return new Promise((resolve, reject) => {
    const headers = { 'content-type': type, 'x-attachment-name': encodeURIComponent(name), ...(extra || {}) };
    const r = http.request({ port: server.address().port, path: '/api/project/' + owner + '/attachment', method: 'PUT', headers }, (x) => {
      const c = [];
      x.on('data', (d) => c.push(d));
      x.on('end', () => {
        const text = Buffer.concat(c).toString();
        let json = null;
        try { json = JSON.parse(text); } catch { /* not JSON */ }
        resolve({ status: x.statusCode, json });
      });
    });
    r.on('error', reject);
    r.end(body);
  });
}
async function upload(owner, name, type, body, extra) {
  const r = await put(owner, name, type, body, extra);
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  return attachments.read(r.json.attachment.id);
}

test('a marked copy of the same project\'s photo keeps the link; anything else is a plain file', async () => {
  const orig = await upload(project.id, 'IMG_1.png', 'image/png', PNG);
  const marked = await upload(project.id, 'IMG_1 (marked).png', 'image/png', PNG, { 'x-attachment-marks': orig.id });
  assert.strictEqual(marked.marks, orig.id, 'the link is kept on the record');
  // Upper case is read as the same id (an id is hex, and the header is the phone's).
  const upper = await upload(project.id, 'b.png', 'image/png', PNG, { 'x-attachment-marks': orig.id.toUpperCase() });
  assert.strictEqual(upper.marks, orig.id);

  const doc = await upload(project.id, 'notes.txt', 'text/plain', Buffer.from('hello'));
  const elsewhere = await upload(other.id, 'theirs.png', 'image/png', PNG);
  for (const [label, value] of [['not an id', 'not-an-id'], ['an id with nothing stored', '0123456789abcdef01234567'],
    ['another project\'s photo', elsewhere.id], ['a file that is not an image', doc.id], ['empty', ''],
    ['an id with more after it', orig.id + 'ff']]) {
    const rec = await upload(project.id, 'x.png', 'image/png', PNG, { 'x-attachment-marks': value });
    assert.strictEqual(rec.marks, undefined, label + ': no link');
  }
  const plain = await upload(project.id, 'plain.png', 'image/png', PNG);
  assert.strictEqual(plain.marks, undefined, 'no header: no link (control)');
  // Review 2: only a picture is kept as a marked copy; text sent with the header is a plain file.
  const notImage = await upload(project.id, 'note.txt', 'text/plain', Buffer.from('words'), { 'x-attachment-marks': orig.id });
  assert.strictEqual(notImage.marks, undefined, 'a file that is not a picture: no link');
  // The page and the phone are not sent the link: the "(marked)" name says what the file is.
  assert.strictEqual('marks' in attachments.rowField(marked), false, 'the row carries no link');
});

test('an agent\'s chat keeps the link too; a photo of the same name in the other scope does not count', async () => {
  // An agent and a project can share an id string: the scope is checked, not only the owner.
  const agent = 'marksagent';
  const twin = projects.create({ name: 'Marks Twin' });
  // Stored directly: the route hands its scope to marksFor unchanged, and a test agent needs no roster entry here.
  const orig = attachments.save('agent', agent, { name: 'a.png', type: 'image/png', bytes: PNG });
  assert.strictEqual(attachments.marksFor(orig.id, 'agent', agent), orig.id, 'agent scope: the link is kept');
  assert.strictEqual(attachments.marksFor(orig.id, 'project', agent), null, 'the same owner name in the project scope: no link');
  assert.strictEqual(attachments.marksFor(orig.id, 'agent', twin.id), null, 'another agent: no link');
});

test('a copy of a marked copy is linked to the photo itself; two copies name the photo once', async () => {
  const orig = await upload(project.id, 'IMG_3.png', 'image/png', PNG);
  const c1 = await upload(project.id, 'IMG_3 (marked).png', 'image/png', PNG, { 'x-attachment-marks': orig.id });
  const c2 = await upload(project.id, 'IMG_3 (marked) (marked).png', 'image/png', PNG, { 'x-attachment-marks': c1.id });
  assert.strictEqual(c2.marks, orig.id, 'the chain resolves to the unmarked photo');

  for (const order of [[orig, c1, c2], [c2, c1, orig], [c1, orig, c2]]) {
    const note = attachments.wireNote(order);
    assert.strictEqual((note.match(/\[attached file: /g) || []).length, 2, 'two copies, two brackets: ' + note);
    assert.strictEqual(note.split(orig.file).length - 1, 1, 'the photo is named once: ' + note);
    assert.strictEqual((note.match(/the original, unmarked: /g) || []).length, 1, note);
    assert.ok(note.includes('another marked copy of the original named above'), note);
    assert.ok(!/unmarked: [^\]]*\(marked\)/.test(note), 'a marked copy is never called unmarked: ' + note);
  }
  // A record that links copy to copy (an older build, or a hand-edited record) never hides the photo.
  const legacy = { ...c2, marks: c1.id };
  const note = attachments.wireNote([orig, c1, legacy]);
  assert.strictEqual(note.split(orig.file).length - 1, 1, note);
  assert.ok(note.includes(legacy.file) && note.includes(c1.file), note);
});

test('the note names the marked copy and the original in one bracket, the original once', async () => {
  const orig = await upload(project.id, 'IMG_2.png', 'image/png', PNG);
  const marked = await upload(project.id, 'IMG_2 (marked).png', 'image/png', PNG, { 'x-attachment-marks': orig.id });
  const doc = await upload(project.id, 'list.txt', 'text/plain', Buffer.from('a list'));

  for (const order of [[orig, marked, doc], [marked, orig, doc], [doc, orig, marked]]) {
    const note = attachments.wireNote(order);
    const brackets = note.match(/\[attached file: /g) || [];
    assert.strictEqual(brackets.length, 2, 'the pair is one bracket, the text file another: ' + note);
    const pair = note.split(' [attached file: ').find((b) => b.includes('marked copy'));
    assert.ok(pair.startsWith(marked.file + " (the person's marked copy: they drew on the photo to show which part they mean; "), pair);
    assert.ok(pair.includes('; the original, unmarked: ' + orig.file + ' ('), pair);
    assert.strictEqual(note.split(orig.file).length - 1, 1, 'the original is named once');
    assert.ok(note.includes(doc.file), 'the other file is still named');
  }

  // Review 9 (after the rebase onto #10470's captions): each caption sits beside its own file and says whose it is.
  const cap = (r, c) => Object.assign({}, r, { caption: c });
  const both = attachments.wireNote([cap(orig, 'the hinge'), cap(marked, 'the red circle')]);
  assert.ok(both.includes("the person's marked copy") && both.indexOf('"the red circle"') < both.indexOf('the original, unmarked:'),
    "the copy's caption comes before the original is named: " + both);
  assert.ok(both.includes('caption for the marked copy: "the red circle"') && both.includes('caption for the original: "the hinge"'), both);
  assert.ok(!both.includes('caption for this file'), 'in the pair, no caption is left as "this file": ' + both);
  const onlyOrig = attachments.wireNote([cap(orig, 'the hinge'), marked]);
  assert.ok(onlyOrig.includes('caption for the original: "the hinge"') && !onlyOrig.includes('caption for the marked copy'), onlyOrig);
  const second = await upload(project.id, 'IMG_2 (marked 2).png', 'image/png', PNG, { 'x-attachment-marks': orig.id });
  const two = attachments.wireNote([orig, marked, cap(second, 'the left edge')]);
  assert.ok(/another marked copy of the original named above; the person's caption for this file: "the left edge"\]/.test(two), two);
  const away = attachments.wireNote([cap(marked, 'the red circle')]);
  assert.ok(/not attached here; the person's caption for this file: "the red circle"\]$/.test(away), away);
  assert.ok(attachments.wireNote([cap(doc, 'my list')]).endsWith('; the person\'s caption for this file: "my list"]'), 'a plain file keeps the plain words');

  // Review 2: a copy whose photo is no longer kept on this computer is still named as a marked copy, without the clause.
  const lost = await upload(project.id, 'IMG_9.png', 'image/png', PNG);
  const lostCopy = await upload(project.id, 'IMG_9 (marked).png', 'image/png', PNG, { 'x-attachment-marks': lost.id });
  fs.rmSync(lost.dir, { recursive: true, force: true });
  const lone = attachments.wireNote([lostCopy]);
  assert.ok(lone.includes("the person's marked copy") && !lone.includes('it is a copy of'), lone);

  // The marked copy alone: the original is named by its name and said not to be here.
  const alone = attachments.wireNote([marked]);
  assert.ok(alone.includes("the person's marked copy"), alone);
  assert.ok(alone.includes('it is a copy of "IMG_2.png", not attached here'), alone);
  assert.ok(!alone.includes(orig.file), 'the original\'s path is not named when it is not attached');

  // The original alone, and files with no marked copy: as before (the control, review 2: a literal, not derived from itself).
  assert.match(attachments.wireNote([orig]), new RegExp('^ \\[attached file: ' + orig.file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' \\(image/png, 1x1, [^)]+\\)\\]$'));
  const plain = attachments.wireNote([orig, doc]);
  assert.strictEqual((plain.match(/\[attached file: /g) || []).length, 2);
  assert.ok(!plain.includes('marked copy'), plain);
});
