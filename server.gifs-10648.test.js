'use strict';
require('./test-support/tmpscope');   // #4273: this file's temp dirs are removed when it exits

/**
 * kosmos#10648: the composer's `/giphy`, through the REAL routes. The board asks our coordinator (stubbed here:
 * remote.macRequest) and fetches pictures only from GIPHY's media hosts (stubbed: unfurl.image); a family computer, a
 * company that switched GIFs off, and a computer not connected to Kosmos+ are refused before anything is sent; Send
 * stores a copy as an ordinary attachment and names it for the agents.
 *
 * Every refusal also asserts nothing was signed or fetched: a refusal that still asked the coordinator would pass a
 * status-only check and spend the shared GIPHY allowance anyway.
 *
 *   node --test server.gifs-10648.test.js
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-gifs-10648-')));
const mk = (n) => { const d = path.join(SANDBOX, n); fs.mkdirSync(d, { recursive: true }); return d; };
process.env.HOME = mk('home');
process.env.AGENT_WORKFORCE_HOME = process.env.HOME;
process.env.AGENT_WORKFORCE_DATA = mk('data');
process.env.AGENT_WORKFORCE_WORKERS = mk('workers');
process.env.AGENT_WORKFORCE_PROJECTS = mk('projects');
process.env.AGENT_WORKFORCE_LAUNCH = mk('launch');
process.env.AGENT_WORKFORCE_TUNNEL_STATE = mk('tunnel');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
// One agent the board knows (a fake pane), for the agent chat's Send.
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(process.env.AGENT_WORKFORCE_DATA, 'fake-panes');
process.env.AGENT_WORKFORCE_FAKE_SESSIONS = path.join(process.env.AGENT_WORKFORCE_DATA, 'fake-sessions');
fs.writeFileSync(process.env.AGENT_WORKFORCE_FAKE_PANES, require('./test-support/fleet').line({ session: 'roomer-discord', claim: 'roomer', title: '✳ idle' }) + '\n');
fs.writeFileSync(process.env.AGENT_WORKFORCE_FAKE_SESSIONS, 'roomer-discord\n');

const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('./engine/store');
const orgpolicy = require('./engine/orgpolicy');
const orgenroll = require('./engine/orgenroll');
const remote = require('./engine/remote');
const unfurl = require('./engine/unfurl');
const attachments = require('./engine/attachments');
const projects = require('./engine/projects');
const gifs = require('./engine/gifs');
require('./test-support/faketmux-win').serveOnWindows();   // kosmos#8378
const { start, server } = require('./server');
const { assertSandboxedDataRoot } = require('./test-support/data-root-sandbox');

assertSandboxedDataRoot(SANDBOX, [store.ROOT, orgpolicy.BUNDLE()]);

/* A 1x1 GIF, the smallest real one. */
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const MEDIA = (id, f) => `https://media1.giphy.com/media/v1.Y2lkPTNk/${id}/${f}`;
const ANSWER = (offset) => ({
  gif: {
    id: 'abc' + offset, title: 'high five GIF',
    preview: { url: MEDIA('abc' + offset, '200.gif'), width: 267, height: 200, size: 400000 },
    send: { url: MEDIA('abc' + offset, 'giphy-downsized.gif'), width: 480, height: 360, size: 1500000 },
  },
  attribution: 'Powered by GIPHY',
});

let enrolled = true;
let kind = null;
let coordinator = (route, body) => ({ ok: true, data: ANSWER(body.offset) });
const signed = [];
const fetched = [];
remote.enrolled = () => enrolled;
remote.macRequest = async (method, route, body) => { signed.push({ method, route, body }); return coordinator(route, body); };
orgenroll.kindStrict = () => kind;
unfurl.image = async (url) => { fetched.push(url); return { ok: true, type: 'image/gif', bytes: GIF }; };

let base;
test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { try { server.close(); } catch { /* best effort */ } });
test.beforeEach(() => {
  enrolled = true; kind = null; signed.length = 0; fetched.length = 0;
  coordinator = (route, body) => ({ ok: true, data: ANSWER(body.offset) });
  apply({});
});

const signer = crypto.generateKeyPairSync('ed25519');
const PINNED = signer.publicKey.export({ format: 'jwk' }).x;
let version = 0;
/* The policy applied as the board applies one (a signed bundle, orgpolicy.refresh). Returns refresh's answer. */
function apply(policy) {
  const now = Math.floor(Date.now() / 1000);
  version += 1;
  const body = 'KST1.' + Buffer.from(JSON.stringify({ typ: 'org_policy', v: 1, org: 'org-1', version, iat: now - 10, exp: now + 86400, policy })).toString('base64url');
  fs.writeFileSync(orgpolicy.BUNDLE(), body + '.' + crypto.sign(null, Buffer.from(body, 'ascii'), signer.privateKey).toString('base64url'));
  fs.writeFileSync(orgpolicy.PINNED(), PINNED);
  return orgpolicy.refresh({ now, pinned: PINNED });
}

const SCREEN = { 'sec-fetch-site': 'same-origin' };
async function call(method, route, body) {
  const res = await fetch(base + route, {
    method, headers: Object.assign({ 'content-type': 'application/json' }, SCREEN),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const buf = Buffer.from(await res.arrayBuffer());
  let json = null; try { json = JSON.parse(buf.toString('utf8')); } catch { /* bytes */ }
  return { status: res.status, json, buf, headers: res.headers };
}

test('the command: only the exact word at the very start, any case; the words folded', () => {
  assert.deepEqual(gifs.parseCommand('/giphy high five'), { words: 'high five' });
  assert.deepEqual(gifs.parseCommand('/GIPHY   high\n\tfive  '), { words: 'high five' });
  assert.deepEqual(gifs.parseCommand('/giphy'), { words: '' });
  assert.deepEqual(gifs.parseCommand('  /giphy cat'), { words: 'cat' });   // spaces around it, as both composers send
  for (const not of ['/giphys cat', 'hi /giphy cat', '/gif cat', 'giphy cat', '']) assert.equal(gifs.parseCommand(not), null, JSON.stringify(not));
});

test('the media rule: https on GIPHY media hosts only, a plain path, no query', () => {
  for (const ok of [MEDIA('a', '200.gif'), 'https://media.giphy.com/media/a/giphy.gif', 'https://i.giphy.com/a.gif', 'https://media4.giphy.com/a/b.gif']) assert.ok(gifs.mediaUrlOk(ok), ok);
  for (const bad of ['http://media1.giphy.com/a.gif', 'https://media5.giphy.com/a.gif', 'https://giphy.com/a.gif', 'https://media1.giphy.com.evil.example/a.gif',
    'https://media1.giphy.com/a.gif?cid=1', 'https://user@media1.giphy.com/a.gif', 'https://media1.giphy.com:444/a.gif', 'https://media1.giphy.com', 'https://127.0.0.1/a.gif', 42, null]) {
    assert.equal(gifs.mediaUrlOk(bad), false, String(bad));
  }
});

test('GET /api/gifs: available when connected; otherwise the reason, in words', async () => {
  let r = await call('GET', '/api/gifs');
  assert.deepEqual(r.json, { available: true, attribution: 'Powered by GIPHY' });
  enrolled = false;
  r = await call('GET', '/api/gifs');
  assert.equal(r.json.available, false);
  assert.match(r.json.because, /connected to Kosmos\+/);
  kind = 'family'; enrolled = true;
  r = await call('GET', '/api/gifs');
  assert.equal(r.json.available, false);
  assert.match(r.json.because, /family/);
});

test('a search goes to the coordinator signed, folded, and comes back with the preview on the board\'s own address', async () => {
  const r = await call('POST', '/api/gifs/search', { q: '  high \t five ', offset: 3 });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(signed, [{ method: 'POST', route: '/v1/mac/gifs/search', body: { q: 'high five', offset: 3 } }]);
  assert.equal(r.json.attribution, 'Powered by GIPHY');
  assert.equal(r.json.gif.id, 'abc3');
  assert.equal(r.json.gif.preview.src, '/api/gifs/image?url=' + encodeURIComponent(MEDIA('abc3', '200.gif')));
  assert.equal(r.json.gif.send.url, MEDIA('abc3', 'giphy-downsized.gif'));
  assert.equal(fetched.length, 0, 'searching fetches no picture; the page asks for the preview itself');
});

test('a coordinator answer naming a picture off GIPHY\'s media hosts is never passed on', async () => {
  coordinator = () => { const a = ANSWER(0); a.gif.send.url = 'https://evil.example/x.gif'; return { ok: true, data: a }; };
  const r = await call('POST', '/api/gifs/search', { q: 'cat' });
  assert.equal(r.status, 200);
  assert.equal(r.json.gif, null);
});

test('nothing found is gif: null, not an error', async () => {
  coordinator = () => ({ ok: true, data: { gif: null, attribution: 'Powered by GIPHY' } });
  const r = await call('POST', '/api/gifs/search', { q: 'zzzz', offset: 7 });
  assert.equal(r.status, 200);
  assert.equal(r.json.gif, null);
});

test('the coordinator\'s refusals become sentences, by status', async () => {
  for (const [status, re] of [[403, /not available for this computer/], [404, /not available on Kosmos\+ yet/], [429, /limit/], [503, /not answering/]]) {
    coordinator = () => ({ ok: false, because: 'the coordinator said ' + status + ' at /v1/mac/gifs/search', refusal: { status, code: null } });
    const r = await call('POST', '/api/gifs/search', { q: 'cat' });
    assert.equal(r.status, 409);
    assert.match(r.json.because, re);
    assert.doesNotMatch(r.json.because, /v1\/mac/, 'the tunnel\'s own words are not shown');
  }
});

test('kosmos#10648: a 503 with no GIPHY key filed reads as not there yet; any other 503 says try again', async () => {
  for (const [code, re, not] of [
    ['gifs_not_configured', /not available on Kosmos\+ yet/, /try again/],
    ['gifs_upstream', /not answering right now; try again in a minute/, /Kosmos\+ yet/],   // CONTROL: the same status, another code
    [null, /not answering right now; try again in a minute/, /Kosmos\+ yet/],             // CONTROL: an older tunnel sends no code
  ]) {
    coordinator = () => ({ ok: false, because: 'the coordinator said 503 at /v1/mac/gifs/search', refusal: { status: 503, code } });
    const r = await call('POST', '/api/gifs/search', { q: 'cat' });
    assert.equal(r.status, 409, String(code));
    assert.match(r.json.because, re, String(code));
    assert.doesNotMatch(r.json.because, not, String(code));
  }
});

test('refused before anything is signed: no words, too many, past the last shuffle, not connected, a family, a company switched off', async () => {
  const cases = [
    [{ q: '' }, /type some words/],
    [{ q: 'x'.repeat(51) }, /50 characters/],
    [{ q: 'cat', offset: 50 }, /no more GIFs/],
    [{ q: 'cat', offset: -1 }, /no more GIFs/],
    [{ q: 'cat', offset: '3' }, /not a place in the results/],
    [{ q: 'cat', offset: 1.5 }, /not a place in the results/],
    [{ q: { a: 1 } }, /type some words/],
  ];
  for (const [body, re] of cases) {
    const r = await call('POST', '/api/gifs/search', body);
    assert.equal(r.status, 409, JSON.stringify(body));
    assert.match(r.json.because, re);
  }
  enrolled = false;
  assert.match((await call('POST', '/api/gifs/search', { q: 'cat' })).json.because, /connected to Kosmos\+/);
  enrolled = true; kind = 'family';
  assert.match((await call('POST', '/api/gifs/search', { q: 'cat' })).json.because, /family/);
  kind = 'company';
  assert.equal(apply({ gifs: { enabled: false } }).refused, null);
  assert.match((await call('POST', '/api/gifs/search', { q: 'cat' })).json.because, /switched GIFs off/);
  assert.equal(signed.length, 0, 'none of them reached the coordinator');
  // The switch on, or absent, allows: the control that the refusals above were the policy's, not the rig's.
  assert.equal(apply({ gifs: { enabled: true } }).refused, null);
  assert.equal((await call('POST', '/api/gifs/search', { q: 'cat' })).status, 200);
  assert.equal(signed.length, 1);
});

test('a family is refused even when its policy switches GIFs on', async () => {
  kind = 'family';
  assert.equal(apply({ gifs: { enabled: true } }).refused, null);
  const r = await call('POST', '/api/gifs/search', { q: 'cat' });
  assert.equal(r.status, 409);
  assert.equal(signed.length, 0);
});

test('a policy bundle with a misshapen gifs switch is refused whole', () => {
  for (const bad of [{ gifs: { enabled: 'no' } }, { gifs: false }, { gifs: { enabled: false, extra: 1 } }, { gifs: [] }]) {
    assert.notEqual(apply(bad).refused, null, JSON.stringify(bad));
  }
});

test('GET /api/gifs/image: a GIPHY picture comes back sandboxed; anything else is refused unfetched', async () => {
  let r = await call('GET', '/api/gifs/image?url=' + encodeURIComponent(MEDIA('a', '200.gif')));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'image/gif');
  assert.match(r.headers.get('content-security-policy'), /sandbox/);
  assert.ok(r.buf.equals(GIF));
  assert.deepEqual(fetched, [MEDIA('a', '200.gif')]);
  fetched.length = 0;
  for (const bad of ['https://evil.example/a.gif', 'http://127.0.0.1:1/a.gif', MEDIA('a', '200.gif') + '?x=1', '']) {
    r = await call('GET', '/api/gifs/image?url=' + encodeURIComponent(bad));
    assert.equal(r.status, 404, bad);
  }
  assert.equal(fetched.length, 0, 'nothing off GIPHY\'s media hosts was fetched');
});

test('a picture that is not a GIF is refused, by its label or by its bytes', async () => {
  unfurl.image = async (url) => { fetched.push(url); return { ok: true, type: 'image/png', bytes: GIF }; };
  try {
    const r = await call('GET', '/api/gifs/image?url=' + encodeURIComponent(MEDIA('a', '200.gif')));
    assert.equal(r.status, 404);
    // Labelled a GIF, but PNG bytes.
    unfurl.image = async (url) => { fetched.push(url); return { ok: true, type: 'image/gif', bytes: Buffer.from('\x89PNG\r\n\x1a\nrest', 'latin1') }; };
    const b = await call('GET', '/api/gifs/image?url=' + encodeURIComponent(MEDIA('a', '200.gif')));
    assert.equal(b.status, 404, 'PNG bytes under a GIF label are refused');
    // CONTROL: real GIF bytes under the same label are served.
    unfurl.image = async (url) => { fetched.push(url); return { ok: true, type: 'image/gif', bytes: GIF }; };
    const ok = await call('GET', '/api/gifs/image?url=' + encodeURIComponent(MEDIA('a', '200.gif')));
    assert.equal(ok.status, 200);
  } finally {
    unfurl.image = async (url) => { fetched.push(url); return { ok: true, type: 'image/gif', bytes: GIF }; };
  }
});

test('Send: a GIF over the picture size cap is refused with a sentence about sending', async () => {
  const p = projects.create({ name: 'Big GIF', agents: [], roster: [], made: { via: 'screen', by: null } });
  const id = p && p.project ? p.project.id : p && p.id;
  unfurl.image = async (url) => { fetched.push(url); return { ok: false, because: 'that image is too large to show' }; };
  try {
    const r = await call('POST', '/api/project/' + encodeURIComponent(id) + '/gif', { url: MEDIA('big', 'giphy-downsized.gif'), words: 'big' });
    assert.match(JSON.stringify(r.json), /too large to send; Shuffle for another/);
  } finally {
    unfurl.image = async (url) => { fetched.push(url); return { ok: true, type: 'image/gif', bytes: GIF }; };
  }
  // CONTROL: the same Send with the picture fetched is copied.
  const ok = await call('POST', '/api/project/' + encodeURIComponent(id) + '/gif', { url: MEDIA('big', 'giphy-downsized.gif'), words: 'big' });
  assert.equal(ok.json && ok.json.ok, true, JSON.stringify(ok.json));
});

test('Send: the GIF is copied into the project\'s attachments as an image and named for the agents', async () => {
  const p = projects.create({ name: 'Launch party', agents: [], roster: [], made: { via: 'screen', by: null } });
  const id = p && p.project ? p.project.id : p && p.id;
  const r = await call('POST', '/api/project/' + encodeURIComponent(id) + '/gif', { url: MEDIA('abc0', 'giphy-downsized.gif'), words: 'High five!' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.text, 'GIF: High five! (Powered by GIPHY)');
  const a = r.json.attachment;
  assert.equal(a.kind, 'image');
  assert.equal(a.type, 'image/gif');
  assert.equal(a.name, 'giphy-high-five.gif');
  assert.equal(a.preview, '/api/attachment/' + a.id + '/preview', 'drawn inline like any attached picture');
  const rec = attachments.read(a.id);
  assert.ok(rec && fs.readFileSync(rec.file).equals(GIF), 'the copy holds the fetched bytes');
  // The stored picture is served back, whole, from the board.
  const served = await call('GET', '/api/attachment/' + a.id + '/preview');
  assert.equal(served.status, 200);
  assert.ok(served.buf.equals(GIF));
});

test('Send is refused, and nothing stored, for an unknown place, a picture off GIPHY, or a family computer', async () => {
  const p = projects.create({ name: 'Refusals', agents: [], roster: [], made: { via: 'screen', by: null } });
  const id = p && p.project ? p.project.id : p && p.id;
  const dir = attachments.ROOT ? attachments.ROOT : path.join(store.ROOT, 'attachments');
  const count = () => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).length : 0);
  const before = count();
  assert.equal((await call('POST', '/api/project/no-such-project/gif', { url: MEDIA('a', 'g.gif'), words: 'x' })).status, 404);
  assert.equal((await call('POST', '/api/agent/no-such-agent/gif', { url: MEDIA('a', 'g.gif'), words: 'x' })).status, 404);
  let r = await call('POST', '/api/project/' + encodeURIComponent(id) + '/gif', { url: 'https://evil.example/a.gif', words: 'x' });
  assert.equal(r.status, 409);
  kind = 'family';
  r = await call('POST', '/api/project/' + encodeURIComponent(id) + '/gif', { url: MEDIA('a', 'g.gif'), words: 'x' });
  assert.equal(r.status, 409);
  assert.match(r.json.because, /family/);
  assert.equal(fetched.length, 0, 'nothing was fetched for any refusal');
  const after = count();
  assert.equal(after, before, 'nothing was stored');
});

test('Send in an agent chat: the GIF is copied into that agent\'s attachments', async () => {
  const r = await call('POST', '/api/agent/roomer/gif', { url: MEDIA('abc0', 'giphy-downsized.gif'), words: 'wave' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.text, 'GIF: wave (Powered by GIPHY)');
  const rec = attachments.read(r.json.attachment.id);
  assert.ok(rec && fs.readFileSync(rec.file).equals(GIF), 'the copy holds the fetched bytes');
  assert.deepEqual(fetched, [MEDIA('abc0', 'giphy-downsized.gif')]);
});

test('GET /api/gifs/image refuses a cross-site read, and fetches nothing for it', async () => {
  const route = '/api/gifs/image?url=' + encodeURIComponent(MEDIA('abc0', '200.gif'));
  const res = await fetch(base + route, { headers: { 'sec-fetch-site': 'cross-site' } });
  assert.notEqual(res.status, 200);
  assert.equal(fetched.length, 0);
  // CONTROL: the same request from the page itself is served, so the refusal is the cross-site rule.
  const ok = await call('GET', route);
  assert.equal(ok.status, 200);
});

test('the GIF routes are not opened to agent tokens: an agent never searches or sends as the person', () => {
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const exact = src.match(/const AGENT_TOKEN_ROUTES = new Set\((\[[^\]]*\])\)/);
  const pats = src.match(/const AGENT_TOKEN_ROUTE_PATTERNS = (\[.*\]);/);
  assert.ok(exact && pats, 'the agent-token route lists moved; this pin reads nothing');
  const routes = new Set(Function('return ' + exact[1])());
  const patterns = Function('return ' + pats[1])();
  const open = (key) => routes.has(key) || patterns.some((re) => re.test(key));
  assert.ok(open([...routes][0]), 'CONTROL: a listed route reads as open');
  for (const key of ['GET /api/gifs', 'POST /api/gifs/search', 'GET /api/gifs/image', 'POST /api/project/p1/gif', 'POST /api/agent/roomer/gif']) {
    assert.ok(!open(key), key + ' is open to agent tokens');
  }
});

test('the posted line never carries an @, so "/giphy @all party" pages nobody', async () => {
  const r = await call('POST', '/api/agent/roomer/gif', { url: MEDIA('abc0', 'giphy-downsized.gif'), words: '@all  @@party' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.text, 'GIF: all party (Powered by GIPHY)');
});

test('GET /api/gifs/image is off where search is off: nothing is fetched for a family or an unconnected computer', async () => {
  const route = '/api/gifs/image?url=' + encodeURIComponent(MEDIA('abc0', '200.gif'));
  kind = 'family';
  assert.equal((await call('GET', route)).status, 404);
  kind = null; enrolled = false;
  assert.equal((await call('GET', route)).status, 404);
  assert.equal(fetched.length, 0);
  // CONTROL: the same read on a connected personal computer is served.
  enrolled = true;
  assert.equal((await call('GET', route)).status, 200);
});


test('kosmos#10648: GIPHY\'s creator credit passes only a plain username, and Send names it in the message', async () => {
  const BAD = ['@all', 'two words', 'x'.repeat(51), 42, 'evil.com', '-ignore', '_x', 'a__lol__b', 'a-_lol_', '', null];
  for (const [user, want] of [['dancing_cat-99', 'dancing_cat-99'], ['x'.repeat(50), 'x'.repeat(50)], ...BAD.map((b) => [b, '']), [undefined, '']]) {
    coordinator = () => { const a = ANSWER(0); a.gif.user = user; return { ok: true, data: a }; };
    const r = await call('POST', '/api/gifs/search', { q: 'cat' });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.gif.user, want, String(user));
  }
  const p = projects.create({ name: 'Credit party', agents: [], roster: [], made: { via: 'screen', by: null } });
  const id = p && p.project ? p.project.id : p && p.id;
  const send = (user) => call('POST', '/api/project/' + encodeURIComponent(id) + '/gif', { url: MEDIA('abc0', 'giphy-downsized.gif'), words: 'high five', user });
  let r = await send('dancing_cat-99');
  assert.equal(r.json.text, 'GIF: high five (by dancing_cat-99, Powered by GIPHY)');
  for (const b of BAD) {             // the Send route is the one a caller can post to directly: none of these is credited
    r = await send(b);
    assert.equal(r.json.text, 'GIF: high five (Powered by GIPHY)', String(b));
  }
  r = await send(undefined);         // CONTROL: no credit given is today's message, unchanged
  assert.equal(r.json.text, 'GIF: high five (Powered by GIPHY)');
});
