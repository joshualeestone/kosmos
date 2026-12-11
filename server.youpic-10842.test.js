'use strict';
require('./test-support/tmpscope'); // kosmos#4273: this file's temp dirs, removed when it exits
/* kosmos#10842: the person's own picture blinked in a direct message, because every redraw builds a new <img> and
 * /api/you/avatar answered no-store, so each one downloaded the picture again (slow through Kosmos+). Now it is kept
 * like an agent's picture: the board gives a version (x-picture-version), a GET asking for that version may be kept,
 * any other stays no-store, and a change is a new version. Against the real server, sandboxed.
 *   node --test server.youpic-10842.test.js */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-youpic-route-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_CONFIG_ROOT = path.join(SANDBOX, 'claude-projects');
fs.mkdirSync(process.env.AGENT_WORKFORCE_WORKERS, { recursive: true });

const test = require('node:test');
const assert = require('node:assert/strict');
const fleet = require('./test-support/fleet');
const { start, server } = require('./server');

// A 1x1 PNG, and a second picture that differs in size.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const PNG2 = Buffer.concat([PNG, Buffer.alloc(16)]);
// The same size as PNG, other bytes: a time-and-size version would not tell them apart (review 1).
const PNG3 = Buffer.from(PNG); PNG3[PNG3.length - 20] ^= 0xff;

let base;
test.before(async () => { await start(0); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => {
  fleet.restore();
  server.closeAllConnections(); server.close();
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

const head = () => fetch(base + '/api/you/avatar', { method: 'HEAD' });
const get = async (v) => {
  const r = await fetch(base + '/api/you/avatar' + (v === undefined ? '' : '?v=' + encodeURIComponent(v)));
  return { status: r.status, cache: r.headers.get('cache-control'), version: r.headers.get('x-picture-version'), body: Buffer.from(await r.arrayBuffer()) };
};
const putPic = (buf) => fetch(base + '/api/you/avatar', { method: 'PUT', headers: { 'content-type': 'image/png' }, body: buf });

test('kosmos#10842: the picture at its own version may be kept; any other version, or none, is never kept', async () => {
  const none = await head();
  assert.equal(none.status, 204, 'no picture yet is 204 (#617)');
  assert.equal(none.headers.get('x-picture-version'), null, 'no picture has no version');

  assert.equal((await putPic(PNG)).status, 200);
  const h = await head();
  assert.equal(h.status, 200);
  const v = h.headers.get('x-picture-version');
  assert.match(String(v), /^[0-9a-f]{20}$/, 'the HEAD gives the version the page asks for');
  assert.equal(h.headers.get('cache-control'), 'no-store', 'the HEAD itself is never kept');

  const kept = await get(v);
  assert.equal(kept.status, 200);
  assert.ok(kept.body.equals(PNG), 'the picture itself');
  assert.match(String(kept.cache), /max-age=31536000/, 'the picture at its version was not keepable, so each redraw downloads it again (the blink)');
  assert.match(String(kept.cache), /private/, 'kept by this browser only');
  for (const other of ['0', undefined, v + 'x']) {
    assert.equal((await get(other)).cache, 'no-store', `?v=${other} was keepable: the page's first ask, or an old one, could show a stale picture`);
  }
});

test('kosmos#10842: a changed picture is a new version, the old version is no longer kept, and removing it says so', async () => {
  assert.equal((await putPic(PNG)).status, 200);
  const v1 = (await head()).headers.get('x-picture-version');
  assert.equal((await putPic(PNG2)).status, 200);
  const v2 = (await head()).headers.get('x-picture-version');
  assert.notEqual(v2, v1, 'a new picture kept the old version: a window that kept it would never show the change');
  const old = await get(v1);
  assert.equal(old.cache, 'no-store', 'the old version is still keepable');
  assert.ok(old.body.equals(PNG2), 'and the answer is the new picture');
  assert.match(String((await get(v2)).cache), /max-age/);

  assert.equal((await fetch(base + '/api/you/avatar', { method: 'DELETE' })).status, 200);
  const gone = await head();
  assert.equal(gone.status, 204);
  assert.equal(gone.headers.get('x-picture-version'), null);
});

test('kosmos#10842: the page asks for the version the board gives, learns a change by itself, and never invents one', () => {
  const html = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  const fn = (name) => { const i = html.indexOf('async function ' + name + '('); assert.ok(i >= 0, name + ' is gone'); return html.slice(i, html.indexOf('\n}\n', i)); };
  const ry = fn('refreshYou');
  assert.match(ry, /r\.headers\.get\('x-picture-version'\)/, 'refreshYou does not read the version from the HEAD');
  assert.match(html, /return '\/api\/you\/avatar\?v=' \+ encodeURIComponent\(YOU_PIC_V === '0' \? '0\.' \+ YOU_PIC_SAVES : YOU_PIC_V\);\n\}/, 'the picture address (before the kept copy is in hand) does not carry the board version, or a save is not a new address without one');
  assert.ok(!/YOU_PIC_V \+= 1/.test(html), 'the page still counts its own version (0, 1, 2 on every page load), which a kept answer would serve stale on another window');
  assert.match(html, /setInterval\(\(\) => \{ if \(!document\.hidden\) refreshYou\(true\); \}, 60000\)/, 'another window does not learn a changed picture');
  assert.match(html, /visibilitychange', \(\) => \{ if \(!document\.hidden\) refreshYou\(true\); \}\)/, 'coming back to the window does not ask');
  assert.match(ry, /const changed = !\(had === null \|\| had === YOU_PIC \+ '\/' \+ YOU_PIC_V\);/, 'a failed ask must count as no change');
  assert.match(ry, /if \(!onlyIfChanged \|\| changed \|\| refreshYou\.mustPaint\) \{ refreshYou\.mustPaint = false; paintYou\(\); \}/, 'a check with no change (or a failed one) redraws anyway');
  const rm = html.slice(html.indexOf("getElementById('you-remove').addEventListener"), html.indexOf("getElementById('you-remove').addEventListener") + 800);
  assert.ok(rm.indexOf('paintYou();') >= 0 && rm.indexOf('paintYou();') < rm.indexOf('await refreshYou()'), 'a removed picture is not gone until the HEAD answers (review 8)');
  assert.ok(ry.indexOf('await fetch') >= 0 && ry.indexOf('had = YOU_PIC') > ry.indexOf('await fetch'), 'YOU_PIC is read before the first await: the page calls refreshYou before its let has run (a TDZ throw)');
});

/* kosmos#10842, measured in WebKit: a picture answered through the service worker is downloaded again for every new
   <img>, so rows draw the person's picture from ONE kept blob: copy per version. This runs the page's own functions
   (lifted from web/index.html) against a stub fetch. */
function youPicPage(answers, opts = {}) {
  const html = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  const from = html.indexOf('let YOU_PIC = false;');
  const to = html.indexOf('\n}\n', html.indexOf('async function keepYouPic(')) + 3;
  const ry = html.indexOf('async function refreshYou(');
  assert.ok(from >= 0 && to > from && ry > to, 'the picture functions moved');
  const src = html.slice(from, to) + html.slice(ry, html.indexOf('\n}\n', ry) + 3);
  const clock = { now: 1000 };
  const calls = [];
  const made = [];
  const revoked = [];
  let paints = 0;
  const ctx = {
    fetch: async (u, o) => { calls.push(((o && o.method) || 'GET') + ' ' + u); return answers((o && o.method) || 'GET', u); },
    URL: { createObjectURL: () => { const u = 'blob:pic-' + made.length; made.push(u); return u; }, revokeObjectURL: (u) => revoked.push(u) },
    ...(opts.noAbort ? {} : { AbortController: class { constructor() { this.signal = {}; } abort() {} } }),
    setTimeout: () => 1,
    Date: { now: () => clock.now },
    clearTimeout: () => {},
    paintYou: () => { paints += 1; },
  };
  vm.createContext(ctx);
  vm.runInContext(src + '\nthis.refreshYou = refreshYou; this.youPicUrl = youPicUrl; this.keepYouPic = keepYouPic;', ctx);
  return { ctx, calls, made, revoked, clock, paints: () => paints };
}
const picAnswer = (v, opts = {}) => (method, u) => {
  if (method === 'HEAD' && opts.gone && opts.gone()) return { status: 204, ok: true, headers: { get: () => null } };
  if (method === 'HEAD') return { status: 200, ok: true, headers: { get: (h) => (h === 'x-picture-version' ? v() : null) } };
  if (opts.fail && opts.fail()) throw new Error('offline');
  const asked = new URL(u, 'http://x').searchParams.get('v');
  return { status: 200, ok: true, headers: { get: (h) => (h === 'x-picture-version' ? (opts.answerV || v()) : null) }, blob: async () => ({ asked }) };
};

test('kosmos#10842 WebKit: rows draw one kept copy per version; a change fetches a new one; a failure falls back to the route', async () => {
  let v = 'aaaaaaaaaaaaaaaaaaaa';
  let failing = false;
  let gone = false;
  const p = youPicPage(picAnswer(() => v, { fail: () => failing, gone: () => gone }));
  await p.ctx.refreshYou();
  assert.equal(p.ctx.youPicUrl(), 'blob:pic-0', 'rows do not draw from the kept copy');
  assert.deepEqual(p.calls, ['HEAD /api/you/avatar', 'GET /api/you/avatar?v=' + v]);
  assert.equal(p.paints(), 2, 'painted at once (review 4) and again from the copy');
  // A check with no change fetches nothing more and repaints nothing (the redraws are what blinked).
  await p.ctx.refreshYou(true);
  assert.equal(p.calls.length, 3, 'an unchanged check fetched the picture again');
  assert.equal(p.paints(), 2, 'an unchanged check repainted');
  // A change elsewhere: painted at once from the route, then from the new copy. The old copy is not let go (review 4:
  // rows of a conversation not being redrawn still point at it).
  v = 'bbbbbbbbbbbbbbbbbbbb';
  await p.ctx.refreshYou(true);
  assert.equal(p.ctx.youPicUrl(), 'blob:pic-1');
  assert.equal(p.paints(), 4);
  assert.deepEqual(p.revoked, [], 'an old copy was let go while rows may still show it');
  // Review 4: a change whose download fails draws the NEW version from the route, never the old copy under it.
  v = 'dddddddddddddddddddd';
  failing = true;
  await p.ctx.refreshYou(true);
  assert.equal(p.ctx.youPicUrl(), '/api/you/avatar?v=' + v, 'the old picture was drawn under the new version');
  assert.equal(p.paints(), 5, 'a change whose download failed was not painted');
  // Review 8: the failed version is not downloaded again at the next minute's check.
  const n = p.calls.length;
  await p.ctx.refreshYou(true);
  assert.equal(p.calls.length, n + 1, 'a failed download was tried again at the next check');
  // Review 9: after 10 minutes it is tried again (a short offline moment must not leave it unkept all day).
  failing = false;
  p.clock.now += 600001;
  await p.ctx.refreshYou(true);
  assert.equal(p.ctx.youPicUrl(), 'blob:pic-2', 'a version that failed once was never kept again');
  // Removed: the copy is dropped, so a picture set again later never shows the removed one.
  failing = false;
  gone = true;
  await p.ctx.refreshYou(true);
  assert.equal(vm.runInContext('YOU_PIC_BLOB', p.ctx), null, 'the removed picture is still held as the copy');
  // CONTROLS: a fetch that fails, or answers another version, leaves rows on the board route.
  const off = youPicPage(picAnswer(() => v, { fail: () => true }));
  await off.ctx.refreshYou();
  assert.equal(off.ctx.youPicUrl(), '/api/you/avatar?v=' + v, 'a failed fetch left no way to draw the picture');
  assert.equal(off.paints(), 1);
  const raced = youPicPage(picAnswer(() => v, { answerV: 'cccccccccccccccccccc' }));
  await raced.ctx.refreshYou();
  assert.equal(raced.made.length, 0, 'a copy of another version was kept under this one');
  assert.equal(raced.ctx.youPicUrl(), '/api/you/avatar?v=' + v);
  // Overlapping checks of one version keep one copy (review 4 nit: no second download is kept).
  const two = youPicPage(picAnswer(() => v));
  await two.ctx.refreshYou();   // learns the version (and keeps one copy); then two downloads race for a new version
  v = 'eeeeeeeeeeeeeeeeeeee';
  vm.runInContext("YOU_PIC_V = 'eeeeeeeeeeeeeeeeeeee';", two.ctx);
  await Promise.all([two.ctx.keepYouPic(), two.ctx.keepYouPic()]);
  assert.equal(two.made.length, 2, 'two overlapping downloads of one version kept two copies');

  // Review 5: a browser with no AbortController (an old WebKit) still keeps the copy.
  const old = youPicPage(picAnswer(() => v), { noAbort: true });
  await old.ctx.refreshYou();
  assert.equal(old.ctx.youPicUrl(), 'blob:pic-0', 'a browser without AbortController never keeps the copy');
});

test('kosmos#10842 review 5: a check answered after a newer one (sent before a remove) does not bring the picture back', async () => {
  const held = [];
  const answers = (method, u) => {
    if (method === 'HEAD') return new Promise((ok) => held.push(ok));
    return { status: 200, ok: true, headers: { get: () => 'aaaaaaaaaaaaaaaaaaaa' }, blob: async () => ({}) };
  };
  const p = youPicPage(answers);
  const older = p.ctx.refreshYou(true);   // the 60 s check, sent before the remove
  const newer = p.ctx.refreshYou();       // the remove's own check
  held[1]({ status: 204, ok: true, headers: { get: () => null } });   // removed: answered first
  await newer;
  held[0]({ status: 200, ok: true, headers: { get: () => 'aaaaaaaaaaaaaaaaaaaa' } });   // the old answer arrives late
  await older;
  assert.equal(vm.runInContext('YOU_PIC', p.ctx), false, 'a late answer from before the remove brought the picture back');
  // Review 6: the remove's own check painted, or was dropped and handed its paint on; either way the removal shows.
  assert.ok(p.paints() >= 1, 'the removal was never painted');
  // Review 6: a plain check (a remove's) dropped by a newer unchanged check still gets its paint.
  const r = youPicPage(answers);
  vm.runInContext("YOU_PIC = false; YOU_PIC_V = '0';", r.ctx);
  const first = held.length;
  const removeCheck = r.ctx.refreshYou();
  const tick = r.ctx.refreshYou(true);
  held[first]({ status: 204, ok: true, headers: { get: () => null } });
  held[first + 1]({ status: 204, ok: true, headers: { get: () => null } });
  await removeCheck; await tick;
  assert.equal(r.paints(), 1, 'a remove whose check was dropped by an unchanged tick was never painted');
  // CONTROL: the same late answer on its own is taken.
  const q = youPicPage(answers);
  const alone = q.ctx.refreshYou(true);
  held[held.length - 1]({ status: 200, ok: true, headers: { get: () => 'aaaaaaaaaaaaaaaaaaaa' } });
  await alone;
  assert.equal(vm.runInContext('YOU_PIC', q.ctx), true);
});

test('kosmos#10842 review 7: with no version from the board, each save is still a new address', async () => {
  const p = youPicPage((method) => ({ status: 200, ok: true, headers: { get: () => null }, blob: async () => ({}) }));
  await p.ctx.refreshYou();
  const before = p.ctx.youPicUrl();
  vm.runInContext('YOU_PIC_SAVES += 1;', p.ctx);   // what the save handler does
  assert.notEqual(p.ctx.youPicUrl(), before, 'a save without a board version kept the same picture address');
  assert.match(p.ctx.youPicUrl(), /^\/api\/you\/avatar\?v=0\.1$/);
  assert.equal(p.made.length, 0, 'a picture with no version was kept as a copy');
});

test('kosmos#10842 review 1: two pictures of the same size saved at once are two versions; an empty or unreadable picture is no picture on HEAD as on GET', async () => {
  const you = require('./engine/you');
  assert.equal(PNG3.length, PNG.length);
  // Both saves get the SAME whole-second time, as a disk that keeps whole seconds records two saves in one second
  // (review 2: without the first stamp, a time-and-size version differed by the milliseconds and this passed vacuously).
  const t = new Date(Math.floor(Date.now() / 1000) * 1000);
  assert.equal((await putPic(PNG)).status, 200);
  const file = you.picturePath();
  fs.utimesSync(file, t, t);
  const st1 = fs.statSync(file);
  const v1 = (await head()).headers.get('x-picture-version');
  assert.equal((await putPic(PNG3)).status, 200);
  fs.utimesSync(you.picturePath(), t, t);
  const st3 = fs.statSync(you.picturePath());
  assert.ok(st1.mtimeMs === st3.mtimeMs && st1.size === st3.size, 'CONTROL: the two files share time and size');
  const v3 = (await head()).headers.get('x-picture-version');
  assert.notEqual(v3, v1, 'two same-size pictures share a version: the first would be kept for a year');
  assert.equal((await get(v1)).cache, 'no-store');

  fs.writeFileSync(file, '');   // an interrupted save
  const empty = await head();
  assert.equal(empty.status, 204, 'an empty picture file is said to be a picture');
  assert.equal(empty.headers.get('x-picture-version'), null);
  assert.equal((await get()).status, 204);

  fs.rmSync(file, { force: true });
  fs.mkdirSync(file);   // a folder where the picture should be: stats with a size, cannot be read
  try {
    const dir = await head();
    assert.equal(dir.status, 204, 'HEAD says there is a picture GET cannot give (a broken image, asked for again every minute)');
    assert.equal((await get()).status, 204);
  } finally { fs.rmSync(file, { recursive: true, force: true }); }
});
