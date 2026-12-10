'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * A link is a link everywhere a person's message is drawn (#355).
 *
 * `pjInline` was written for the project room and was correct: a pasted URL
 * became a real link with trailing punctuation excluded. The other three rows
 * kept `esc(text)`, so the same paste was a link in one box and dead
 * characters in the next box along. Nobody chose that. These run the real
 * renderers, lifted from the page, and check two things at each site: a URL
 * is an anchor, and markup is still escaped, because linking must not become
 * a way in for HTML.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const page = require('./test-support/page');

// Sandbox before the fixture is required: it writes a real worker instruction file.
const os = require('node:os');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-links-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(process.env.AGENT_WORKFORCE_DATA, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
const fleet = require('./test-support/fleet');
const { codeOnly } = require('./test-support/code-only');
const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = page.scriptOf(PAGE);
test.after(() => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });
/* The card the renderers read CURRENT from: a real one from the real reader
   (house rule), reduced to the two fields they use. */
const DANA = (() => {
  const board = fleet.install([fleet.agent('dana', { displayName: 'Dana', state: 'idle' })]);
  try { const { sessionName, name } = board.agents[0]; return { sessionName, name }; } finally { board.restore(); }
})();
const lift = (names) => names.map((n) => page.lift(SCRIPT, n)).join('\n');

const TEXT = 'see https://example.test/page. and <b>not bold</b>';
const expectLinked = (html, where) => {
  assert.match(html, /<a class="xlink" href="https:\/\/example\.test\/page" target="_blank" rel="noreferrer noopener">https:\/\/example\.test\/page<\/a>\./,
    where + ': the URL is not a link, or the trailing full stop was swallowed into it');
  assert.doesNotMatch(html, /<b>not bold<\/b>/, where + ': markup reached the page unescaped');
  assert.match(html, /&lt;b&gt;not bold&lt;\/b&gt;/, where + ': the markup was dropped rather than escaped');
};

test('pjInline links a URL and escapes everything else', () => {
  const fn = new Function(lift(['esc', 'pjInline']) + '\nreturn pjInline;')();
  expectLinked(fn(TEXT), 'pjInline');
  assert.equal(fn('no links here <i>x</i>'), 'no links here &lt;i&gt;x&lt;/i&gt;', 'a message with no URL changed');
});


test('direct messages link a URL (dmRow), both directions', () => {
  const fn = new Function('CURRENT', 'let LAST = []; let YOU_PIC = false; let DISC_TINTS = ["#dfe5ea"]; let DISC_INKS = ["#4a5560"];\n' + lift(['esc', 'pjInline', 'pjPreviewCard', 'pjSize', 'pjWords', 'pjFiles', 'pjAttachmentCards', 'pjFileWord', 'pjAttachmentCard', 'pjWhen', 'pjWhenPart', 'pjWhenLive', 'pjSentence', 'placedWords', 'pjVerdict', 'dmWho', 'tskAgentName', 'pjAvatarVer', 'discTint', 'discInk', 'discIndex', 'initials', 'dmRow', 'pjRich', 'pjRichSpans', 'pjListDepth']) + '\nreturn dmRow;')(DANA);
  expectLinked(fn({ from: 'dana', text: TEXT, at: new Date().toISOString() }, 'Dana'), 'dmRow theirs');
  expectLinked(fn({ from: 'you', you: true, text: TEXT, at: new Date().toISOString() }, 'Dana'), 'dmRow mine');
});

test('a project message row links a URL (pjMsg)', () => {
  const src = lift(['esc', 'pjInline', 'pjPreviewCard', 'pjSize', 'pjWords', 'pjFiles', 'pjAttachmentCards', 'pjFileWord', 'pjAttachmentCard', 'pjWhen', 'pjWhenPart', 'pjWhenLive', 'pjSentence', 'placedWords', 'pjVerdict', 'pjMsg', 'pjRich', 'pjRichSpans', 'pjListDepth']);
  const fn = new Function('document', 'pjAnnounce', src + '\nreturn pjMsg;')({ getElementById: () => null }, () => {});
  expectLinked(fn({ from: 'dana', text: TEXT, at: new Date().toISOString() }, 'Dana'), 'pjMsg');
});

test('no render site escapes a message text directly any more', () => {
  // The regression this card is about: a fifth row added with esc(text) would
  // be dead text again. Every row that draws a person's or agent's message
  // text goes through an inline renderer -- pjInline for the room row, and
  // pjRich (its superset: same links + escaping, plus #2067 markdown) for the
  // talk thread and the project message row -- never esc(text) directly.
  for (const fn of ['dmRow', 'pjMsg', 'pjRoomRow']) {
    const body = page.lift(SCRIPT, fn);
    assert.doesNotMatch(body, /esc\((r|m)\.text\)/, fn + ' draws message text with esc() instead of pjInline()/pjRich()');
  }
});

/* ---- the link preview card (#357), page half --------------------------- */
test('a preview card renders from the engine shape, escaped, and refuses what it must', () => {
  const fn = new Function(lift(['esc', 'pjPreviewCard']) + '\nreturn pjPreviewCard;')();
  const full = fn({ url: 'https://example.test/p.', title: 'A <b>page</b>', description: 'Two <i>lines</i>', image: '/api/preview-image/abc', site: 'example.test' });
  assert.match(full, /^<a class="lpv" href="https:\/\/example\.test\/p\." target="_blank" rel="noreferrer noopener">/);
  assert.match(full, /<img src="\/api\/preview-image\/abc" alt="" loading="lazy">/);
  assert.match(full, /lpv-title">A &lt;b&gt;page&lt;\/b&gt;</, 'the title reached the page unescaped or was dropped');
  assert.match(full, /lpv-desc">Two &lt;i&gt;lines&lt;\/i&gt;</);
  assert.match(full, /lpv-site">example\.test</);
  // Text-only card, host derived from the URL when the engine gave none.
  const text = fn({ url: 'https://docs.example.test/a/b', title: 'Docs' });
  assert.match(text, /lpv-site">docs\.example\.test</);
  assert.doesNotMatch(text, /lpv-img/);
  // Absence is absence: no preview, no tags, a non-http URL, all render nothing.
  for (const bad of [undefined, null, 'x', {}, { url: 'https://x.test' }, { url: 'javascript:alert(1)', title: 't' }, { url: 'ftp://x.test/f', title: 't' }]) {
    assert.equal(fn(bad), '', 'rendered a card for ' + JSON.stringify(bad));
  }
  // The image is board-served or nothing: a remote image would make the
  // viewer's browser fetch from the linked host, which is the leak Josh
  // ruled out.
  const remote = fn({ url: 'https://x.test', title: 't', image: 'https://evil.test/i.png' });
  assert.doesNotMatch(remote, /evil\.test/, 'a remote image URL reached the page');
  assert.doesNotMatch(remote, /lpv-img/);
});

test('every message row draws the preview card under its text', () => {
  for (const fn of ['dmRow', 'pjMsg', 'pjRoomRow']) {
    const body = page.lift(SCRIPT, fn);
    assert.match(body, /pjPreviewCard\((r|m)\.preview\)/, fn + ' does not draw the preview card');
  }
  // And a row with a preview really carries it (the real dmRow, both directions).
  const dm = new Function('CURRENT', 'let LAST = []; let YOU_PIC = false; let DISC_TINTS = ["#dfe5ea"]; let DISC_INKS = ["#4a5560"];\n' + lift(['esc', 'pjInline', 'pjPreviewCard', 'pjSize', 'pjWords', 'pjFiles', 'pjAttachmentCards', 'pjFileWord', 'pjAttachmentCard', 'pjWhen', 'pjWhenPart', 'pjWhenLive', 'pjSentence', 'placedWords', 'pjVerdict', 'dmWho', 'tskAgentName', 'pjAvatarVer', 'discTint', 'discInk', 'discIndex', 'initials', 'dmRow', 'pjRich', 'pjRichSpans', 'pjListDepth']) + '\nreturn dmRow;')(DANA);
  const preview = { url: 'https://example.test/p', title: 'Page', site: 'example.test' };
  for (const m of [{ from: 'dana', text: 'see https://example.test/p', at: new Date().toISOString(), preview }, { from: 'you', you: true, text: 'see https://example.test/p', at: new Date().toISOString(), preview }]) {
    const html = dm(m, 'Dana');
    assert.match(html, /class="lpv"/, 'the card is missing from a row that carries a preview');
    assert.match(html, /class="xlink"/, 'the inline link went missing when the card arrived');
  }
  const plain = dm({ from: 'dana', text: 'hello', at: new Date().toISOString() }, 'Dana');
  assert.doesNotMatch(plain, /lpv/, 'a row with no preview drew a card');
});

/* ---- the attached document card (#358), page half ---------------------- */
test('an attachment card renders by kind from the upload route shape, and never as an empty card', () => {
  const fn = new Function(lift(['esc', 'pjSize', 'pjWords', 'pjFiles', 'pjAttachmentCards', 'pjFileWord', 'pjAttachmentCard']) + '\nreturn pjAttachmentCard;')();
  const base = { id: 'a1', name: 'Brief <v2>.pdf', type: 'application/pdf', size: 123456, url: '/api/attachment/a1', preview: '/api/attachment/a1/preview', kind: 'pdf' };
  const pdf = fn(base);
  assert.match(pdf, /^<a class="att att-pdf haspic" href="\/api\/attachment\/a1" download="Brief &lt;v2&gt;\.pdf">/);
  assert.match(pdf, /<img src="\/api\/attachment\/a1\/preview" alt="" loading="lazy">/);
  assert.match(pdf, /att-name">Brief &lt;v2&gt;\.pdf</, 'the name reached the page unescaped or was dropped');
  // The kind in a person's word, never the MIME type (#420, Josh names Word,
  // Excel, PowerPoint, PDF, screenshots as what he will upload).
  assert.match(pdf, /att-meta">PDF · 121 KB</);
  assert.equal(new Function('return ' + page.lift(SCRIPT, 'pjFileWord'))()('application/vnd.openxmlformats-officedocument.presentationml.presentation', 'deck.pptx', 'other'), 'PowerPoint');
  assert.equal(new Function('return ' + page.lift(SCRIPT, 'pjFileWord'))()('', 'budget.xlsx', 'other'), 'Excel spreadsheet');
  assert.equal(new Function('return ' + page.lift(SCRIPT, 'pjFileWord'))()('image/png', 'Screenshot.png', 'image'), 'Image');
  assert.equal(new Function('return ' + page.lift(SCRIPT, 'pjFileWord'))()('application/octet-stream', 'thing.sketch', 'other'), 'SKETCH file');
  // An image shows itself; text and other show no picture even with a preview path.
  assert.match(fn({ ...base, kind: 'image', type: 'image/png' }), /att-image haspic/);
  assert.doesNotMatch(fn({ ...base, kind: 'text', preview: '/api/attachment/a1/preview' }), /att-pic/);
  assert.doesNotMatch(fn({ ...base, kind: 'other', preview: null }), /att-pic/);
  // No preview the board could make: name, type, size, never a blank picture.
  const bare = fn({ ...base, preview: null });
  assert.doesNotMatch(bare, /att-pic|haspic/);
  assert.match(bare, /att-name">Brief/);
  // Refusals: no attachment, a non-board url, a remote preview.
  for (const bad of [undefined, null, {}, { ...base, url: 'https://evil.test/f' }]) assert.equal(fn(bad), '', 'rendered for ' + JSON.stringify(bad));
  assert.doesNotMatch(fn({ ...base, preview: 'https://evil.test/p.png' }), /evil/, 'a remote preview reached the page');
  // An unknown kind falls back to other rather than to nothing.
  assert.match(fn({ ...base, kind: 'zip', preview: null }), /att att-other/);
});

test('every message row draws the attachment card, and the + and drop targets are wired, with no dead button', () => {
  for (const fn of ['dmRow', 'pjMsg', 'pjRoomRow']) {
    // Every file, via pjAttachmentCards (#420): a renderer drawing `m.attachment` alone shows one card of several.
    assert.match(page.lift(SCRIPT, fn), /pjAttachmentCards\((r|m)\)/, fn + ' does not draw every attachment card');
  }
  const words = codeOnly(PAGE);
  assert.match(words, /<button class="attachbtn" id="pj-attach"[^>]*aria-label="Add a file to this conversation"/, 'the room + is missing or unnamed');
  assert.match(words, /<button class="attachbtn" id="d-attach"[^>]*aria-label="Add a file to this conversation"/, 'the agent page + is missing or unnamed');
  // The "drop a file / @ a name" composer hint was removed in #2711 item 9.
  // The + posts to the upload routes Angel specified, one per surface.
  /* The route's shape (#389): PUT the bytes to /attachment, then the
     surface's own sender posts the message with the id. */
  assert.match(SCRIPT, /'\/api\/project\/' \+ encodeURIComponent\(PJ_CURRENT\) \+ '\/attachment'/, 'the room + does not upload to the project attachment route');
  assert.match(SCRIPT, /'\/api\/agent\/' \+ encodeURIComponent\(CURRENT \? CURRENT\.sessionName : ''\) \+ '\/attachment'/, 'the agent + does not upload to the agent attachment route');
  assert.match(SCRIPT, /method: 'PUT',\s*\n\s*(?:\/\*[^*]*\*\/\s*)?headers: \{ 'content-type': file\.type \|\| 'application\/octet-stream', 'x-attachment-name': encodeURIComponent\(file\.name\), 'x-attachment-size': String\(file\.size\) \}/, 'the upload is not a raw PUT with the name and the file\'s own size (kosmos#9016) in its headers');
  /* Attach, then send (Josh, 2026-08-23 1:59 PM): a picked file waits on a
     chip beside the composer, and the surface's own sender carries every
     pending id with the words as `attachments`, clearing them on success. */
  assert.match(SCRIPT, /attachAdd\(where, \{ id: body\.attachment\.id, name: body\.attachment\.name, \.\.\.\(cut \? \{ incomplete: true \} : \{\}\) \}\)/, 'the upload does not attach the file to the composer (with kosmos#9016\'s mark when it did not arrive whole)');
  assert.doesNotMatch(SCRIPT, /await where\.send\(/, 'the upload still sends on pick');
  /* #3419: the talk (/thread) sender dropped the old `chose ? ... : (pendingIds ...)`
     answer-menu wrapper, so its send body now reads exactly like the room sender's.
     Assert the pendingIds body appears TWICE -- once per composer (the project room
     and the agent page) -- which verifies BOTH carry the pending ids without pinning
     the removed wrapper. */
  /* #3745 / #4256: both bodies also carry `reply_to`, so both are built with Object.assign, and each
     still carries every pending id as `attachments`: this form twice, once per composer. */
  assert.equal(
    (SCRIPT.match(/body: JSON\.stringify\(Object\.assign\(\{ text \},\s*pendingIds\.length \? \{ attachments: pendingIds \} : \{\},/g) || []).length,
    2, 'the project room and the agent page composers must both carry the pending ids in their send body');
  assert.equal((SCRIPT.match(/else if \(attachList\(ATTACH_AGENT\)\.length\) sendTalk\(/g) || []).length, 2, 'Send (click and Enter) with files and no words does nothing on one of the two paths');
  /* Keyed by agent and by project, like the drafts: a switch repaints the
     right chips, and a send clears only the target it went to. */
  assert.match(SCRIPT, /const ATTACH_PENDING = \{ room: \{\}, agent: \{\} \};/, 'pending files are one list per composer, not keyed by target');
  assert.match(SCRIPT, /attachPaint\(ATTACH_AGENT\);\s*\/\/ this agent's pending files/, 'opening an agent does not repaint its own chips');
  assert.match(SCRIPT, /attachPaint\(ATTACH_ROOM\);\s*\/\/ this project's pending files/, 'opening a project does not repaint its own chips');
  // kosmos#10648: "&& !attachment": a send that brought its own file (a GIF) leaves the person's attached files alone.
  assert.match(SCRIPT, /if \(pendingIds\.length && !attachment\) attachClear\(ATTACH_AGENT, sentName\);/, 'the talk sender clears the current composer rather than the sent agent');
  assert.match(SCRIPT, /if \(pendingIds\.length && !attachment\) attachClear\(ATTACH_ROOM, sentProject\);/, 'the room sender clears the current composer rather than the sent project');
  /* The room reads its text AFTER the names are substituted in. */
  // #4359: a box holding only Reply's mention keeps it in front of the names.
  assert.match(SCRIPT, /input\.value = \(onlyMention \? replyMention : ''\) \+ attachList\(ATTACH_ROOM\)\.map\(\(r\) => r\.name\)\.join\(', '\);\n\s*const text = input\.value;/, 'the room sends the text captured before the names were put in the box');
  assert.match(PAGE, /id="pj-attach-file" type="file" multiple/, 'the room picker takes one file at a time');
  assert.match(PAGE, /id="d-attach-file" type="file" multiple/, 'the agent picker takes one file at a time');
  // The size limit is the route's; the page says so before sending (#6734: the figure is held equal to the route's
  // in server.attachment-stream-6734.test.js).
  assert.match(SCRIPT, /file\.size > ATTACH_MAX_BYTES\)/);
});

test('a message that is only its attachment\'s name draws the card once, not the name twice (#358)', () => {
  const fn = new Function('CURRENT', 'let LAST = []; let YOU_PIC = false; let DISC_TINTS = ["#dfe5ea"]; let DISC_INKS = ["#4a5560"];\n' + lift(['esc', 'pjInline', 'pjPreviewCard', 'pjSize', 'pjWords', 'pjFiles', 'pjAttachmentCards', 'pjFileWord', 'pjAttachmentCard', 'pjWhen', 'pjWhenPart', 'pjWhenLive', 'pjSentence', 'placedWords', 'pjVerdict', 'dmWho', 'tskAgentName', 'pjAvatarVer', 'discTint', 'discInk', 'discIndex', 'initials', 'dmRow', 'pjRich', 'pjRichSpans', 'pjListDepth']) + '\nreturn dmRow;')(DANA);
  const att = { id: 'a1', name: 'lease notes.txt', type: 'text/plain', size: 12, url: '/api/attachment/a1', preview: null, kind: 'text' };
  const only = fn({ from: 'dana', text: 'lease notes.txt', at: new Date().toISOString(), attachment: att }, 'Dana');
  assert.equal((only.match(/lease notes\.txt/g) || []).length, 2, 'expected the name in the card (text and download attribute) only');
  assert.doesNotMatch(only, /<\/b>lease notes\.txt/, 'the file name is drawn as the message words above its own card');
  const words = fn({ from: 'dana', text: 'here is the lease', at: new Date().toISOString(), attachment: att }, 'Dana');
  assert.match(words, /<\/b>here is the lease/, 'real words were dropped because a file came with them');
});

test('a message with several files draws every card, and hides the joined names the same way (#420)', () => {
  const fn = new Function('CURRENT', 'let LAST = []; let YOU_PIC = false; let DISC_TINTS = ["#dfe5ea"]; let DISC_INKS = ["#4a5560"];\n' + lift(['esc', 'pjInline', 'pjPreviewCard', 'pjSize', 'pjWords', 'pjFiles', 'pjAttachmentCards', 'pjFileWord', 'pjAttachmentCard', 'pjWhen', 'pjWhenPart', 'pjWhenLive', 'pjSentence', 'placedWords', 'pjVerdict', 'dmWho', 'tskAgentName', 'pjAvatarVer', 'discTint', 'discInk', 'discIndex', 'initials', 'dmRow', 'pjRich', 'pjRichSpans', 'pjListDepth']) + '\nreturn dmRow;')(DANA);
  const a = { id: 'a1', name: 'one.txt', type: 'text/plain', size: 12, url: '/api/attachment/a1', preview: null, kind: 'text' };
  const b = { id: 'b2', name: 'two.pdf', type: 'application/pdf', size: 3000, url: '/api/attachment/b2', preview: '/api/attachment/b2/preview', kind: 'pdf' };
  const at = new Date().toISOString();
  /* The route serves both shapes: `attachments` (all) and `attachment` (the first). */
  const both = fn({ from: 'dana', text: 'one.txt, two.pdf', at, attachment: a, attachments: [a, b] }, 'Dana');
  assert.equal((both.match(/class="att att-/g) || []).length, 2, 'two files, one card');
  assert.ok(both.indexOf('one.txt') < both.indexOf('two.pdf'), 'the cards are out of order');
  assert.doesNotMatch(both, /<\/b>one\.txt, two\.pdf/, 'the joined names are drawn as words above their own cards');
  const captioned = fn({ from: 'dana', text: 'both of these', at, attachment: a, attachments: [a, b] }, 'Dana');
  assert.match(captioned, /<\/b>both of these/, 'the caption was dropped');
  assert.equal((captioned.match(/class="att att-/g) || []).length, 2);
  /* An older row with only `attachment` still draws its one card. */
  const old = fn({ from: 'dana', text: 'one.txt', at, attachment: a }, 'Dana');
  assert.equal((old.match(/class="att att-/g) || []).length, 1);
  assert.doesNotMatch(old, /<\/b>one\.txt/);
});

/* kosmos#7239 (Josh 10-26): a bare web address, written without https://, is a link too, opened as https://. Things
   that only look like one stay plain: a file name, a version, a dotted code name, an email, anything in code. */
const BARE = 'go to meridianworks.kosmosplus.com, or example.com/path. Not notes.md, 0.7.70, store.ROOT, Kosmos.app, logger.info, requirements.in, logo.ai, settings.dev, claude.ai or a@b.com';
const expectBare = (html, where) => {
  assert.match(html, /<a class="xlink" href="https:\/\/meridianworks\.kosmosplus\.com" target="_blank" rel="noreferrer noopener">meridianworks\.kosmosplus\.com<\/a>,/,
    where + ': a bare host is not a link, or its comma went into it');
  assert.match(html, /<a class="xlink" href="https:\/\/example\.com\/path" target="_blank" rel="noreferrer noopener">example\.com\/path<\/a>\./,
    where + ': a bare host with a path is not a link, or its full stop went into it');
  const anchors = html.match(/<a class="xlink"/g) || [];
  assert.equal(anchors.length, 2, where + ': something that only looks like an address was linked: ' + html);
  for (const plain of ['notes.md', '0.7.70', 'store.ROOT', 'Kosmos.app', 'logger.info', 'requirements.in', 'logo.ai', 'settings.dev', 'claude.ai']) assert.ok(html.includes(plain), where + ': ' + plain + ' went missing');
};

test('kosmos#7239: a bare web address is a link everywhere a message is drawn, look-alikes stay plain', () => {
  // pjInline has no bare arm: its only caller is a code block's path label, which is a file name (review 2).
  const inline = new Function(lift(['esc', 'pjInline']) + '\nreturn pjInline;')();
  assert.doesNotMatch(inline('Makefile.in example.com'), /<a /, 'pjInline linked a bare word');
  const rich = new Function(lift(['esc', 'pjBareWeb', 'pjBareSplit', 'pjRich', 'pjRichSpans', 'pjListDepth', 'pjCiteKey']) + '\nreturn pjRich;')();
  expectBare(rich(BARE), 'pjRich');
  // Code is never linked, in a span or a block.
  const inCode = rich('run `example.com` now');
  assert.doesNotMatch(inCode, /<a /, 'an address inside a code span was linked: ' + inCode);
  // CONTROL: the https:// form still links, as #355 has it.
  assert.match(rich('see https://example.com.'), /href="https:\/\/example\.com"/);
  // Review 1: a stronger sign links an ambiguous ending; a markdown link target is a link; quotes stay outside.
  assert.match(rich('see claude.ai/settings'), /href="https:\/\/claude\.ai\/settings"/);
  assert.match(rich('[the dashboard](meridianworks.kosmosplus.com)'), /<a class="xlink" href="https:\/\/meridianworks\.kosmosplus\.com"[^>]*>meridianworks\.kosmosplus\.com<\/a>/);
  assert.match(rich('say "example.com" now'), /&quot;<a class="xlink" href="https:\/\/example\.com"[^>]*>example\.com<\/a>&quot;/);
  // Review 2: an & or < after the address is never cut, so no stray ; is shown.
  assert.match(rich('see example.com/a& now'), /<a class="xlink" href="https:\/\/example\.com\/a&amp;"[^>]*>example\.com\/a&amp;<\/a> now/);
  // Review 2: a label that is itself the address is not a second link.
  const twice = rich('[example.com](https://example.com)');
  assert.equal((twice.match(/<a /g) || []).length, 1, 'the label and the target are both links: ' + twice);
  for (const lbl of ['**example.com**', 'example.com.', 'see example.com']) {
    const out = rich('[' + lbl + '](https://e.com)');
    assert.equal((out.match(/<a /g) || []).length, 1, 'label ' + lbl + ' became a second link: ' + out);
  }
  // Review 1: a cited project file keeps its Show me, even when its name looks like a host.
  const spans = new Function(lift(['esc', 'pjBareWeb', 'pjBareSplit', 'pjRichSpans', 'pjCiteKey', 'pjListDepth']) + '\nreturn pjRichSpans;')();
  const cited = spans('see brand.io and example.com', new Set(['brand.io']));
  assert.match(cited, /<span class="ref">brand\.io<button class="refgo"/, 'a cited file lost its Show me chip: ' + cited);
  assert.doesNotMatch(cited, /href="https:\/\/brand\.io"/, 'a cited file became a website link');
  assert.match(cited, /href="https:\/\/example\.com"/, 'CONTROL: the address beside it is still a link');
  // Review 2: dressed in bold, quotes, parens or 's, it is still the file.
  for (const dressed of ['**brand.io**', '(brand.io)', '"brand.io"', "brand.io's"]) {
    const out = spans('see ' + dressed + ' now', new Set(['brand.io']));
    assert.match(out, /<span class="ref">brand\.io<button/, dressed + ' lost its Show me: ' + out);
    assert.doesNotMatch(out, /xlink/, dressed + ' became a website link: ' + out);
  }
  // Review 3: an address with a path is a website, even when its last part is a cited file.
  const gh = spans('see "github.com/o/r/blob/main/README.md" now', new Set(['README.md']));
  assert.match(gh, /href="https:\/\/github\.com\/o\/r\/blob\/main\/README\.md"/, 'a quoted address with a path became a chip: ' + gh);
});

test('kosmos#7239 review 1: a code block\'s path label is never a website', () => {
  const links = new Function(lift(['esc', 'pjBareWeb', 'pjBareSplit', 'pjInline', 'pjCiteKey', 'pjLinkPaths', 'pjListDepth']) + '\nreturn pjLinkPaths;')();
  assert.doesNotMatch(links('Makefile.in', new Set()), /<a /);
  assert.doesNotMatch(links('deploy.dev', null), /<a /);
  assert.doesNotMatch(links('example.com', null), /<a /, 'a path label shaped like a host became a link');
});
