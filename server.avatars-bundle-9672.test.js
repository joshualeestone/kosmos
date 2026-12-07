'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9672 slice 2: GET /api/avatars, every agent's picture in one answer (engine/avatarbundle.js), and the page's
 * use of it (web/index.html avatarSrc). Through Kosmos+ each request is a tunnel round trip, and 22 rail pictures queued
 * behind the start-up reads; one request, sent before them, is one round trip.
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-avatars-bundle-9672-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'kosmos-projects');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');

const test = require('node:test');
const assert = require('node:assert/strict');
const { start, server } = require('./server');
const store = require('./engine/store');
const bundle = require('./engine/avatarbundle');
const { codeOnly } = require('./test-support/code-only');
const fleet = require('./test-support/fleet');
const status = require('./engine/status');
require('./test-support/data-root-sandbox').assertSandboxedDataRoot(SANDBOX, [store.ROOT]);

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a5d5b1b40000000049454e44ae426082', 'hex');
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(60, 7)]);
let base;

/* A picture saved at a time with milliseconds (a whole-second time is left out of the bundle, as the single route never
   keeps one), returned as its version. */
function saveAt(name, type, bytes, ms) {
  store.saveAvatar(name, type, bytes);
  fs.utimesSync(store.avatarPath(name), ms / 1000, ms / 1000);
  return store.avatarVersion(name);
}

/* The running agents, given to the route rather than read through tmux (kosmos#9689): the tmux stand-in is a shell script
   Windows cannot run, and with no roster the route refuses every picture, by design, so the tests that expect pictures
   got none there. Nobody is borrowing a name; the gate's own tests below set other rosters and put this one back. */
const NOBODY = () => fleet.line({ session: 'someone-else-discord' });
const IDLE = () => 'Worked for 1m\n> \n';
function nobodyBorrowing() { status.setPaneSource(NOBODY); status.setPaneCapture(IDLE); }
test.before(async () => {
  nobodyBorrowing();
  saveAt('alpha', 'image/png', PNG, 1700000000111);
  saveAt('beta', 'image/jpeg', JPG, 1700000000222);
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => {
  status.setPaneSource(null);
  status.setPaneCapture(null);
  try { server.closeAllConnections(); server.close(); } catch { /* going away */ }
  try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ }
});

test('one answer carries every picture, at the version status reports, typed by its bytes', async () => {
  const res = await fetch(base + '/api/avatars');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'private, no-cache', 'revalidated every load, never served stale');
  assert.match(res.headers.get('etag') || '', /^"av-[0-9a-f]{32}"$/);
  const j = await res.json();
  assert.deepEqual(Object.keys(j.pictures).sort(), ['alpha', 'beta']);
  assert.equal(j.pictures.alpha.v, store.avatarVersion('alpha'), 'the version is status\'s avatarVer, or the page never uses it');
  assert.equal(j.pictures.alpha.v, 1700000000111);
  assert.equal(j.pictures.alpha.type, 'image/png');
  assert.equal(j.pictures.beta.type, 'image/jpeg');
  assert.deepEqual(Buffer.from(j.pictures.alpha.data, 'base64'), PNG, 'the bytes are the stored picture');
});

test('a reload that changed nothing is a 304 with no body; a new picture is a new etag', async () => {
  const first = await fetch(base + '/api/avatars');
  const etag = first.headers.get('etag');
  await first.arrayBuffer();
  const again = await fetch(base + '/api/avatars', { headers: { 'if-none-match': etag } });
  assert.equal(again.status, 304);
  assert.equal((await again.arrayBuffer()).byteLength, 0);
  const weak = await fetch(base + '/api/avatars', { headers: { 'if-none-match': 'W/' + etag } });
  assert.equal(weak.status, 304, 'a weak form of the same tag matches too');
  saveAt('alpha', 'image/png', PNG, 1700000000333);
  const after = await fetch(base + '/api/avatars', { headers: { 'if-none-match': etag } });
  assert.equal(after.status, 200, 'a changed picture must not be answered 304');
  assert.notEqual(after.headers.get('etag'), etag);
  assert.equal((await after.json()).pictures.alpha.v, 1700000000333);
});

test('left out, so the page draws it from the route: not an image by its bytes, too big, or a whole-second time', () => {
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'avdir-'));
  const put = (f, bytes, ms) => { fs.writeFileSync(path.join(dir, f), bytes); fs.utimesSync(path.join(dir, f), ms / 1000, ms / 1000); };
  put('good.png', PNG, 1700000000444);
  put('fake.png', Buffer.from('not a picture at all'), 1700000000444);
  put('huge.jpg', Buffer.concat([JPG, Buffer.alloc(bundle.PICTURE_MAX)]), 1700000000444);
  put('whole.png', PNG, 1700000000000);
  put('notes.txt', Buffer.from('x'), 1700000000444);
  const p = bundle.plan({ dir });
  assert.deepEqual(p.list.map((e) => e.key).sort(), ['fake', 'good'], 'the size and the time are read from the stat');
  assert.deepEqual(Object.keys(bundle.read(p.list).pictures), ['good'], 'a file that is not an image is dropped on read');
});

test('a picture that fails to read, or changed since the plan, marks the answer incomplete (sent no-store, never cached)', () => {
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'avinc-'));
  for (const k of ['gone', 'grew', 'kept']) { const f = path.join(dir, k + '.png'); fs.writeFileSync(f, PNG); fs.utimesSync(f, 1700000000.5, 1700000000.5); }
  const p = bundle.plan({ dir });
  assert.equal(bundle.read(p.list).incomplete, false, 'CONTROL: nothing changed, a complete answer');
  fs.rmSync(path.join(dir, 'gone.png'));
  fs.writeFileSync(path.join(dir, 'grew.png'), Buffer.concat([PNG, Buffer.alloc(9)]));
  const got = bundle.read(p.list);
  assert.equal(got.incomplete, true);
  assert.deepEqual(Object.keys(got.pictures), ['kept']);
});

test('the total is capped: past TOTAL_MAX the rest are left out, not cut', () => {
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'avcap-'));
  const big = Buffer.concat([JPG, Buffer.alloc(bundle.PICTURE_MAX - JPG.length)]);
  const n = Math.ceil(bundle.TOTAL_MAX / big.length) + 2;
  for (let i = 0; i < n; i++) {
    const f = path.join(dir, 'a' + String(i).padStart(2, '0') + '.jpg');
    fs.writeFileSync(f, big); fs.utimesSync(f, 1700000000.5, 1700000000.5);
  }
  const got = bundle.read(bundle.plan({ dir }).list).pictures;
  const total = Object.values(got).reduce((s, x) => s + Buffer.from(x.data, 'base64').length, 0);
  assert.ok(total <= bundle.TOTAL_MAX, 'over the cap: ' + total);
  assert.ok(Object.keys(got).length > 0 && Object.keys(got).length < n, 'some, not all: ' + Object.keys(got).length + ' of ' + n);
  for (const x of Object.values(got)) assert.equal(Buffer.from(x.data, 'base64').length, big.length, 'a picture is whole or absent');
});

test('HEAD answers the same validator and no body, reading no picture', async () => {
  const g = await fetch(base + '/api/avatars');
  assert.deepEqual(Object.keys((await g.json()).pictures).sort(), ['alpha', 'beta'], 'CONTROL: the GET holds the pictures, or equal validators prove nothing');
  const h = await fetch(base + '/api/avatars', { method: 'HEAD' });
  assert.equal(h.status, 200);
  assert.equal(h.headers.get('etag'), g.headers.get('etag'));
  assert.equal((await h.arrayBuffer()).byteLength, 0);
});

test('the single route\'s gate: a borrowed name, or any name while the running agents cannot be read, is not in it', async () => {
  const keys = async () => Object.keys((await (await fetch(base + '/api/avatars')).json()).pictures).sort();
  try {
    nobodyBorrowing();
    assert.deepEqual(await keys(), ['alpha', 'beta'], 'CONTROL: with nobody borrowing, both are served, so what follows is the gate');
    for (const stranger of ['alpha', 'Alpha', 'al.pha']) {
      status.setPaneSource(() => fleet.line({ session: stranger, title: 'stranger' }));
      assert.deepEqual(await keys(), ['beta'], 'a pane Kosmos did not start, named ' + stranger + ', gets no picture from here');
      const one = await fetch(base + '/api/agent/alpha/avatar'); await one.arrayBuffer();
      assert.notEqual(one.status, 200, 'PRE-CONTROL: the single route refuses it too (' + stranger + ')');
    }
    status.setPaneSource(() => { throw new Error('tmux is not answering'); });
    assert.deepEqual(await keys(), [], 'while the running agents cannot be read, no picture at all');
  } finally {
    nobodyBorrowing();
  }
});

test('one answer reads the running agents once, however many pictures it holds', async () => {
  let reads = 0;
  try {
    status.setPaneSource(() => { reads += 1; return NOBODY(); });
    status.setPaneCapture(IDLE);
    const r = await fetch(base + '/api/avatars');
    const j = await r.json();
    assert.ok(Object.keys(j.pictures).length >= 2, 'PRE-CONTROL: two or more pictures, or one read per picture looks the same');
    assert.equal(reads, 1, 'the running agents were read ' + reads + ' times for one answer (it blocks the board\'s thread)');
  } finally {
    nobodyBorrowing();
  }
});

test('a removed agent leaves the answer, matched as the store keys it; a removed list that cannot be read is no pictures', async () => {
  const file = path.join(store.ROOT, 'removed.json');
  const keys = async () => { const r = await fetch(base + '/api/avatars'); return { etag: r.headers.get('etag'), keys: Object.keys((await r.json()).pictures).sort() }; };
  const before = await keys();
  assert.ok(before.keys.includes('beta'), 'CONTROL: beta is there before it is removed');
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify([{ name: 'Be.Ta' }]));   // a name whose key is beta, not the key itself
    const after = await keys();
    assert.ok(!after.keys.includes('beta'), 'a removed agent\'s picture is still served');
    assert.ok(after.keys.includes('alpha'));
    assert.notEqual(after.etag, before.etag, 'a removal must change the validator, or a reload is answered 304 with it');
    fs.writeFileSync(file, '{ not a list');
    assert.deepEqual((await keys()).keys, [], 'a removed list that cannot be read must not serve every picture');
  } finally {
    fs.rmSync(file, { force: true });
  }
});

test('the same guard as the board\'s other whole-board reads: no cross-site and no sibling read', async () => {
  for (const site of ['cross-site', 'same-site']) {
    const r = await fetch(base + '/api/avatars', { headers: { 'sec-fetch-site': site } });
    await r.arrayBuffer();
    assert.equal(r.status, 403, site);
  }
  const own = await fetch(base + '/api/avatars', { headers: { 'sec-fetch-site': 'same-origin' } });
  await own.arrayBuffer();
  assert.equal(own.status, 200, 'CONTROL: the page\'s own same-origin read is answered');
});

test('skip and refuse leave a key out, and change the validator', () => {
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'avskip-'));
  for (const k of ['one', 'two', 'three']) { const f = path.join(dir, k + '.png'); fs.writeFileSync(f, PNG); fs.utimesSync(f, 1700000000.5, 1700000000.5); }
  const all = bundle.plan({ dir });
  assert.deepEqual(all.list.map((e) => e.key), ['one', 'three', 'two']);
  const skipped = bundle.plan({ dir, skip: new Set(['two']) });
  assert.deepEqual(skipped.list.map((e) => e.key), ['one', 'three'], 'a removed agent\'s picture is skipped');
  assert.notEqual(skipped.etag, all.etag);
  assert.deepEqual(bundle.plan({ dir, refuse: (k) => k === 'one' }).list.map((e) => e.key), ['three', 'two']);
  assert.deepEqual(bundle.plan({ dir, refuse: () => { throw new Error('x'); } }).list, [], 'a refusal that throws refuses');
});

/* The page half, run from the page's own source. */
const CODE = codeOnly(fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8'));
function fnSource(name) {
  const start = CODE.indexOf('function ' + name + '(');
  assert.notEqual(start, -1, name + ' is gone from the page');
  let depth = 0; let open = false;
  for (let i = start; i < CODE.length; i += 1) {
    if (CODE[i] === '{') { depth += 1; open = true; } else if (CODE[i] === '}') { depth -= 1; if (open && depth === 0) return CODE.slice(start, i + 1); }
  }
  throw new Error('no end for ' + name);
}

test('the page draws from the bundle only at the version status reports, else from the route as before', () => {
  const ctx = { AVATAR_BUNDLE: new Map() };
  vm.createContext(ctx);
  vm.runInContext(fnSource('avatarFileKey') + '\n' + fnSource('avatarSrc') + '\nthis.avatarSrc = avatarSrc;', ctx);
  assert.equal(ctx.avatarSrc('Alpha.One', 1700000000111), '/api/agent/Alpha.One/avatar?v=1700000000111', 'no bundle: the route');
  ctx.AVATAR_BUNDLE.set('alphaone', { v: 1700000000111, url: 'blob:x/1' });
  assert.equal(ctx.avatarSrc('Alpha.One', 1700000000111), 'blob:x/1', 'keyed as the store keys the file (safeKey)');
  assert.equal(ctx.avatarSrc('Alpha.One', '1700000000111'), 'blob:x/1', 'a version read back from an address is a string');
  assert.equal(ctx.avatarSrc('Alpha.One', 1700000000999), '/api/agent/Alpha.One/avatar?v=1700000000999', 'a newer picture is never the bundle\'s');
  assert.equal(ctx.avatarSrc('Alpha.One', 0), '/api/agent/Alpha.One/avatar?v=0', 'no version, no bundle');
  assert.equal(ctx.avatarSrc('beta', undefined), '/api/agent/beta/avatar?v=0');
});

test('the page asks for the bundle before its start-up reads and its first status poll', () => {
  const at = CODE.indexOf("fetch('/api/avatars')");
  assert.notEqual(at, -1, 'the page no longer asks for /api/avatars');
  const firstTick = CODE.indexOf('\ntick();');
  const firstRoles = CODE.indexOf("fetch('/api/roles')");
  const firstWorlds = CODE.indexOf("fetch('/api/worlds/names'");
  for (const [what, i] of [['the first poll', firstTick], ['the roles read', firstRoles], ['the worlds read', firstWorlds]]) {
    assert.ok(i > 0, 'PRE-CONTROL: ' + what + ' not found, so this order says nothing');
    assert.ok(at < i, 'the bundle is asked for after ' + what + ', so it queues behind it');
  }
  /* After the fetch wrapper, so it carries X-Kosmos-Board-Page like every page read (kosmos#8781). */
  assert.ok(CODE.indexOf('X-Kosmos-Board-Page') < at, 'the bundle is asked for before the page\'s fetch wrapper is in place');
});

test('pictures drawn from the route before the bundle landed are pointed at it, only at the same version', () => {
  const ctx = { AVATAR_BUNDLE: new Map() };
  vm.createContext(ctx);
  vm.runInContext(fnSource('avatarFileKey') + '\n' + fnSource('avatarSrc') + '\n' + fnSource('avatarSwapToBundle') + '\nthis.swap = avatarSwapToBundle;', ctx);
  ctx.AVATAR_BUNDLE.set('alpha', { v: 111, url: 'blob:x/a' });
  const el = (tag, attr, val) => ({ tagName: tag, a: { [attr]: val }, getAttribute(k) { return this.a[k]; }, setAttribute(k, v) { this.a[k] = v; } });
  const img = el('IMG', 'src', '/api/agent/alpha/avatar?v=111');
  const svg = el('image', 'href', '/api/agent/alpha/avatar?v=111');
  const newer = el('IMG', 'src', '/api/agent/alpha/avatar?v=222');
  const other = el('IMG', 'src', '/api/agent/beta/avatar?v=111');
  let asked = '';
  ctx.swap({ querySelectorAll(q) { asked = q; return [img, svg, newer, other]; } });
  assert.match(asked, /img\[src\^="\/api\/agent\/"\]/);
  assert.match(asked, /image\[href\^="\/api\/agent\/"\]/);
  assert.equal(img.a.src, 'blob:x/a');
  assert.equal(svg.a.href, 'blob:x/a', 'the org chart draws pictures as SVG image href');
  assert.equal(newer.a.src, '/api/agent/alpha/avatar?v=222', 'a newer version is left on the route');
  assert.equal(other.a.src, '/api/agent/beta/avatar?v=111', 'a picture the bundle does not hold is left on the route');
});

test('kosmos#8909: the page decodes the bundle itself; its only fetch is /api/avatars, never a data: address', () => {
  const html = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  const start = html.indexOf('const AVATAR_BUNDLE_READY = (() => {');
  assert.ok(start > 0, 'the bundle block is in web/index.html');
  const end = html.indexOf('\n})();', start);
  assert.ok(end > start, 'the bundle block ends');
  // Code only: the block's own comments say "a fetch of a data: address", which is not a call. The stripper is naive:
  // a '//' or '/*' inside a string or a regex would eat code after it, and a fetch called another way (self['fetch'])
  // is not seen. None of those shapes is in the block today; the one-fetch check below is what caught the real one.
  const code = html.slice(start, end).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  assert.match(code, /atob\(/, 'control: the decode loop is in the block read here');
  const calls = code.match(/\bfetch\s*\(([^)]*)\)/g) || [];
  assert.deepStrictEqual(calls, ["fetch('/api/avatars')"], 'one fetch, of the bundle route');
  assert.doesNotMatch(code, /fetch\s*\(\s*[`'"]?\s*data:/, 'no fetch of a data: address (the connect policy refuses it)');
});
