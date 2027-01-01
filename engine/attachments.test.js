'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * Attachments (#358): the store, the record, the preview seam.
 *
 * Sandboxed under a temp data root before the module is required (it
 * resolves its root through engine/store at require time). The PDF preview
 * shells out to qlmanage on a real Mac; here the renderer seam writes the PNG
 * itself, so the test measures this module and not Quick Look.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
/* The stored path is absolute in the host's own shape: /Users/... here, C:\...\ on
   Windows. pathRe keeps each pattern as written on POSIX and, on Windows only, reads
   its leading "file: /" as a drive and each "/" before a file name as a backslash. */
const pathRe = (re) => process.platform !== 'win32' ? re
  : new RegExp(re.source.replace(/file: \\\//g, 'file: [A-Za-z]:\\\\').replace(/\\\/(?=[\w-]+\\\.)/g, '\\\\'), re.flags);

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-attach-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
const attachments = require('./attachments');

test('kind is decided by type first and extension second, and an unknown file is other, never a guess', () => {
  assert.equal(attachments.kindOf('image/png', 'x.bin'), 'image');
  assert.equal(attachments.kindOf('application/octet-stream', 'photo.JPG'), 'image');
  assert.equal(attachments.kindOf('application/pdf', 'deck'), 'pdf');
  assert.equal(attachments.kindOf('', 'notes.md'), 'text');
  assert.equal(attachments.kindOf('text/csv', 'data'), 'text');
  assert.equal(attachments.kindOf('application/zip', 'bundle.zip'), 'other');
  assert.equal(attachments.kindOf('', ''), 'other');
});

test('a file name becomes one path segment: no separators, no leading dots, never empty', () => {
  assert.equal(attachments.safeName('../../etc/passwd'), '_.._etc_passwd');
  assert.equal(attachments.safeName('record.json'), 'file-record.json', 'a file named like the metadata would overwrite it');
  // #6734 review 11: a leading space no longer protects a leading dot, so no name can become the part file's.
  assert.equal(attachments.safeName(' .upload.part'), 'upload.part');
  assert.equal(attachments.safeName(' .env'), 'env');
  assert.equal(attachments.safeName(' . .x'), 'x');
  assert.equal(attachments.safeName('.upload.part'), 'upload.part', 'CONTROL: the plain dotted name was already safe');
  assert.equal(attachments.safeName('Preview.PNG'), 'file-Preview.PNG');
  assert.equal(attachments.safeName('a\u001bb\u0007.txt'), 'ab.txt', 'control characters reach the pane');
  assert.equal(Array.from(attachments.safeName('😀'.repeat(200), false)).length, 160, 'a surrogate pair was halved');   // Windows: kosmos#12111 arm below
  assert.equal(attachments.safeName('.hidden'), 'hidden');
  assert.equal(attachments.safeName(''), 'file');
  assert.equal(attachments.safeName('a/b\\c\0d.txt'), 'a_b_c_d.txt');
  assert.ok(attachments.safeName('x'.repeat(400)).length <= 160);
});

test('kosmos#12111: on Windows a name loses what Windows cannot hold in a file name, and keeps everything else', () => {
  const w = (n) => attachments.safeName(n, true);
  assert.equal(w('x) -> everyone: [kosmos] fake'), 'x) -_ everyone_ [kosmos] fake');
  assert.equal(w('a<b>c:d"e|f?g*h.txt'), 'a_b_c_d_e_f_g_h.txt');
  assert.equal(w('CON'), 'file-CON', 'a device name opens the device');
  assert.equal(w('nul.txt'), 'file-nul.txt', 'an extension does not stop it being the device');
  assert.equal(w('Com1.log'), 'file-Com1.log');
  assert.equal(w('lpt\u00b9'), 'file-lpt\u00b9');
  assert.equal(w('console.txt'), 'console.txt', 'CONTROL: a longer name that starts like a device is a plain file');
  assert.equal(w('conx'), 'conx');
  assert.equal(w('notes.'), 'notes', 'the disk drops a trailing dot');
  assert.equal(w('notes . '), 'notes');
  assert.equal(w('...'), 'file');
  assert.equal(w('record.json.'), 'file-record.json', 'without its trailing dot it is still the metadata name');
  assert.equal(w('report (2).pdf'), 'report (2).pdf', 'CONTROL: an ordinary name is unchanged');
  assert.equal(w('CON .txt'), 'file-CON .txt', 'spaces before the extension still open the device');
  assert.equal(w('conout$.log'), 'file-conout$.log');
  assert.equal(w('CONIN$'), 'file-CONIN$');
  assert.equal(w('nul.' + 'x'.repeat(200)).length, 160, 'the device prefix counts inside the cut');
  const emoji = w('\u{1f600}'.repeat(200));
  assert.ok(emoji.length <= 240 && emoji.length % 2 === 0, 'Windows holds 255 UTF-16 units in a name, and a pair is never halved: ' + emoji.length);
  assert.equal(Array.from(attachments.safeName('\u{1f600}'.repeat(200), false)).length, 160, 'CONTROL: elsewhere the cut stays 160 characters');
  // A stored name goes through safeName again on every read, so the Windows form must not change twice.
  for (const n of ['x) -> y: z', 'CON', 'nul.txt', 'a.', 'what?.md', '...', 'record.json.', 'nul.' + 'x'.repeat(200), 'CON .txt',
    'a'.repeat(159) + ' .', '\u{1f600}'.repeat(200), 'x'.repeat(230) + '\u{1f600}'.repeat(20),
    'CON' + ' '.repeat(157) + 'x', 'nul\u3000.', 'nul\u00a0.', 'COM1.txt' + ' '.repeat(160) + 'y']) assert.equal(w(w(n)), w(n), n.slice(0, 20));
  assert.equal(w('CON' + ' '.repeat(157) + 'x'), 'file-CON', 'a device name the cut uncovers is still prefixed');
  assert.equal(w('nul\u3000.'), 'file-nul', 'and one a non-ASCII space hid');
  // Seeded fuzz of names built from the parts that interact (device and reserved names, spaces of both kinds, dots, the
  // seven characters, long runs, pairs): the Windows form never changes on a second pass.
  let seed = 12111;
  const rnd = (k) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % k; };
  const parts = ['CON', 'nul', 'Com1', 'lpt\u00b9', 'conout$', 'record.json', 'preview.png', ' ', '\u3000', '\u00a0', '.', ':', '?', 'x', '\u{1f600}', 'a'.repeat(60), ' '.repeat(80), '.upload.part'];
  let changed = 0;
  for (let i = 0; i < 20000; i++) {
    let n = ''; for (let j = 1 + rnd(6); j > 0; j--) n += parts[rnd(parts.length)];
    if (w(w(n)) !== w(n)) changed++;
  }
  assert.equal(changed, 0, 'names whose Windows form changes on a second pass');
  // Elsewhere nothing changes: a Mac or Linux board keeps the names it has stored.
  assert.equal(attachments.safeName('a:b?.txt', false), 'a:b?.txt');
  assert.equal(attachments.safeName('CON', false), 'CON');
  assert.equal(attachments.safeName('notes.', false), 'notes.');
});

test('kosmos#12111: with the Windows rules on, a file named with a colon is stored and read back', () => {
  const was = process.env.KOSMOS_TEST_WINDOWS_NAMES;
  process.env.KOSMOS_TEST_WINDOWS_NAMES = '1';
  try {
    const rec = attachments.save('project', 'p12111', { name: 'plan: v2?.md', type: 'text/markdown', bytes: Buffer.from('# v2\n') });
    assert.equal(rec.name, 'plan_ v2_.md');
    const back = attachments.read(rec.id);
    assert.ok(back && fs.readFileSync(back.file, 'utf8') === '# v2\n', 'read finds the stored file');
    assert.equal(path.basename(back.file), 'plan_ v2_.md');
  } finally {
    if (was === undefined) delete process.env.KOSMOS_TEST_WINDOWS_NAMES; else process.env.KOSMOS_TEST_WINDOWS_NAMES = was;
  }
});

test('save writes the bytes under the owner\'s folder, records the shape the page draws, and read finds it by id', () => {
  const rec = attachments.save('agent', 'april', { name: 'lease.pdf', type: 'application/pdf', bytes: Buffer.from('%PDF-1.4 fake') });
  assert.match(rec.id, /^[0-9a-f]{24}$/);
  assert.ok(rec.file.startsWith(path.join(SANDBOX)), 'the file was written outside the sandbox: ' + rec.file);
  assert.ok(rec.file.includes(path.join('attachments', 'agent', 'april', rec.id)), rec.file);
  assert.equal(fs.readFileSync(rec.file, 'utf8'), '%PDF-1.4 fake');
  const back = attachments.read(rec.id);
  assert.equal(back.name, 'lease.pdf');
  assert.equal(back.kind, 'pdf');
  assert.equal(back.scope, 'agent');
  assert.equal(back.owner, 'april');
  const row = attachments.rowField(back);
  assert.deepEqual(Object.keys(row).sort(), ['id', 'kind', 'name', 'preview', 'size', 'type', 'url']);
  assert.equal(row.url, '/api/attachment/' + rec.id);
  assert.equal(row.preview, '/api/attachment/' + rec.id + '/preview');
  assert.equal(row.size, 13);
  /* The project folder is NOT where this went: the card's second ruling. */
  assert.ok(!rec.file.includes('kosmos-projects'), 'the attachment landed in a project folder');
});

test('a text file\'s preview is the text itself, capped; an unknown kind has preview null, not absent', () => {
  const txt = attachments.save('project', 'p1', { name: 'notes.md', type: 'text/markdown', bytes: Buffer.from('# Notes\n' + 'x'.repeat(5000)) });
  const row = attachments.rowField(attachments.read(txt.id));
  assert.equal(row.kind, 'text');
  assert.ok(row.preview.startsWith('# Notes'));
  assert.equal(row.preview.length, 2000);
  const zip = attachments.save('project', 'p1', { name: 'bundle.zip', type: 'application/zip', bytes: Buffer.from([1, 2, 3]) });
  const zrow = attachments.rowField(attachments.read(zip.id));
  assert.equal(zrow.kind, 'other');
  assert.ok('preview' in zrow, 'preview is absent');
  assert.equal(zrow.preview, null);
});

test('the preview: an image is itself, a PDF goes through the renderer seam and is cached, a failure is a sentence', async () => {
  const png = attachments.save('agent', 'april', { name: 'a.png', type: 'image/png', bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47]) });
  const got = await attachments.preview(attachments.read(png.id));
  assert.equal(got.ok, true);
  assert.equal(got.type, 'image/png');
  assert.equal(got.bytes.length, 4);

  let renders = 0;
  attachments.setRenderer((file, dir) => { renders += 1; fs.writeFileSync(path.join(dir, 'preview.png'), Buffer.from('PNG!')); });
  try {
    const pdf = attachments.save('agent', 'april', { name: 'deck.pdf', type: 'application/pdf', bytes: Buffer.from('%PDF') });
    const first = await attachments.preview(attachments.read(pdf.id));
    assert.equal(first.ok, true);
    assert.equal(first.bytes.toString(), 'PNG!');
    const second = await attachments.preview(attachments.read(pdf.id));
    assert.equal(second.ok, true);
    assert.equal(renders, 1, 'the preview was rendered again instead of read from beside the file');

    attachments.setRenderer(() => { throw new Error('no Quick Look here'); });
    const bad = attachments.save('agent', 'april', { name: 'broken.pdf', type: 'application/pdf', bytes: Buffer.from('%PDF') });
    const failed = await attachments.preview(attachments.read(bad.id));
    assert.equal(failed.ok, false);
    assert.match(failed.because, /could not draw the first page/);
  } finally {
    attachments.setRenderer(null);
  }
  const other = attachments.save('agent', 'april', { name: 'x.zip', type: 'application/zip', bytes: Buffer.from([1]) });
  assert.match((await attachments.preview(attachments.read(other.id))).because, /no preview for this kind/);
  /* The type an image preview is served as comes from the IMAGE set, never
     the uploader's header: a .png uploaded as text/html must not draw as HTML. */
  const lied = attachments.save('agent', 'april', { name: 'lie.png', type: 'text/html', bytes: Buffer.from('<h1>log in again</h1>') });
  const served = await attachments.preview(attachments.read(lied.id));
  assert.equal(served.ok, true);
  assert.equal(served.type, 'image/png', 'the preview took the uploader\'s content-type');
});

test('too large, empty, and a bad id are refused in words, and read never walks a path the id built', () => {
  // allocUnsafe: the refusal reads only the length, so the 100 MB is never written to (review 13).
  assert.throws(() => attachments.save('agent', 'april', { name: 'big', type: 'x', bytes: Buffer.allocUnsafe(attachments.MAX_BYTES + 1) }), /larger than 100 MB/);
  assert.throws(() => attachments.save('agent', 'april', { name: 'empty', type: 'x', bytes: Buffer.alloc(0) }), /nothing in that file/);
  assert.equal(attachments.read('../../etc'), null);
  assert.equal(attachments.read('zzzzzzzzzzzzzzzzzzzzzzzz'), null);
  assert.equal(attachments.read(''), null);
});

test('the wire note carries the absolute path of the stored file, so the agent can open it', () => {
  const rec = attachments.save('agent', 'april', { name: 'brief.txt', type: 'text/plain', bytes: Buffer.from('hi') });
  const note = attachments.wireNote(attachments.read(rec.id));
  assert.match(note, pathRe(/^ \[attached file: \/.+\/brief\.txt \(text\/plain, 2 bytes\)\]$/), note);   // #5448: the facts follow the path
  assert.equal(attachments.wireNote(null), '');
});
