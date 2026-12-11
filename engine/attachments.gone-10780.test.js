'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10780: a room post's file that the board no longer holds is marked, so its card says so instead of offering
 * Open in Finder for nothing. engine/attachments.js withPresence (used by the room route in server.js) and the card
 * (web/index.html pjAttachmentCard).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-attach-gone-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
const attachments = require('./attachments');
const page = require('../test-support/page');

const PROJECT = 'acme-books';
const saved = (name) => attachments.rowField(attachments.read(attachments.save('project', PROJECT, { name, type: 'application/octet-stream', bytes: Buffer.from('hello'), by: 'person' }).id));

test('kosmos#10780: a file still held is returned unchanged (CONTROL); its file gone with its record kept reads as not in the backup; both gone reads as removed', () => {
  const kept = saved('ledger.docx');
  assert.deepEqual(attachments.withPresence(kept, PROJECT), kept, 'held: unchanged');
  const lost = saved('report.docx');
  const dir = path.dirname(attachments.read(lost.id).file);
  fs.unlinkSync(attachments.read(lost.id).file);   // as a restore leaves it: record.json backed up, the file refused
  assert.ok(fs.existsSync(path.join(dir, 'record.json')));
  assert.deepEqual(attachments.withPresence(lost, PROJECT), { ...lost, gone: 'backup', preview: null });
  fs.rmSync(dir, { recursive: true, force: true });
  assert.equal(attachments.withPresence(lost, PROJECT).gone, 'removed');
  // Looked up in THIS project's folder only: the same id under another project is not this post's file.
  assert.equal(attachments.withPresence(kept, 'another-project').gone, 'removed');
});

test('kosmos#10780: anything odd is returned as it came, never thrown', () => {
  for (const odd of [null, undefined, 5, 'x', {}, { id: '../../etc' }, { id: 'zz' }]) assert.deepEqual(attachments.withPresence(odd, PROJECT), odd);
});

test('kosmos#10780: the card for a gone file says so and is not a link, opens nothing; a held file is still the link (CONTROL)', () => {
  const PAGE = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
  const SCRIPT = page.scriptOf(PAGE);
  const { pjAttachmentCard, PV_ATTS } = new Function(page.liftAll(SCRIPT, ['esc', 'pjSize', 'pjFileWord', 'pjAttachmentCard'])
    + '\nconst PV_ATTS = new Map();\nreturn { pjAttachmentCard, PV_ATTS };')();
  const id = 'a'.repeat(24);
  const base = { id, name: 'report.docx', type: '', size: 2048, kind: 'other', url: '/api/attachment/' + id, preview: null };
  const gone = pjAttachmentCard({ ...base, gone: 'backup' });
  assert.match(gone, /This file was not in the backup/);
  assert.doesNotMatch(gone, /<a |href=|data-att=/);
  assert.match(pjAttachmentCard({ ...base, gone: 'removed' }), /This file is no longer here/);
  const held = pjAttachmentCard(base);
  assert.match(held, /^<a class="att att-other" href="\/api\/attachment\/a{24}"/);
  assert.doesNotMatch(held, /not in the backup/);
});

test('kosmos#10780: the room route marks each post file through withPresence, on both the one-file and many-file fields', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /\{ attachment: attachments\.withPresence\(m\.attachment, id\) \}/);
  assert.match(src, /\{ attachments: m\.attachments\.map\(\(a\) => attachments\.withPresence\(a, id\)\) \}/);
});
