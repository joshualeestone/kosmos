'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/** #529: the token doors. One engine, a spec per service; each door checks with the service, keeps mode 600, never answers the token. */
const test = require('node:test');
const assert = require('node:assert/strict');
const NO_POSIX_MODES = require('../test-support/skip-on-win32').skipOnWin32('it checks POSIX file modes, which Windows does not keep');   // kosmos#8378
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-tokendoors-'));
const { SPECS, bySlug, byName, routes } = require('./tokendoors');
const { DIR } = require('./tokendoor');

test('every spec is whole: a pill name, a route slug, a variable name, a place to make the token, a verify call, an accept rule', () => {
  const seenSlug = new Set(); const seenVar = new Set();
  for (const s of SPECS) {
    assert.match(s.slug, /^[a-z0-9-]+$/, s.name + ' slug');
    assert.match(s.envVar, /^[A-Z][A-Z0-9_]*$/, s.name + ' envVar');
    assert.match(s.where, /^https:\/\//, s.name + ' where');
    assert.ok(s.whereText, s.name + ' whereText');
    assert.match(s.verify.url, /^https:\/\//, s.name + ' verify url');
    assert.equal(typeof s.verify.headers('x'), 'object', s.name + ' headers');
    assert.equal(typeof s.accept, 'function', s.name + ' accept');
    assert.ok(!seenSlug.has(s.slug) && !seenVar.has(s.envVar), s.name + ' collides with another door');
    seenSlug.add(s.slug); seenVar.add(s.envVar);
    for (const w of [s.where, s.whereText, s.hint || '']) assert.ok(!w.includes('—'), s.name + ' carries an em dash');
  }
  assert.equal(routes()['Discord'], '/api/svc/discord');
});

test('not connected until a token is held, and what is not a token is refused before the service is asked', async () => {
  const d = bySlug('discord');
  let asked = 0;
  d.setFetcher(async () => { asked += 1; return { ok: true, status: 200, body: { username: 'kittybot' } }; });
  const st = await d.state();
  assert.equal(st.connected, false); assert.equal(st.held, false); assert.equal(st.service, 'Discord'); assert.equal(st.envVar, 'DISCORD_BOT_TOKEN');
  for (const bad of ['', '  ', 'two words', 'short']) {
    const r = await d.connect(bad);
    assert.ok(r.refused, JSON.stringify(bad) + ' was not refused');
  }
  assert.equal(asked, 0, 'the service was asked about something that is not a token');
  d.setFetcher(null);
});

test('a token the service accepts is stored mode 600 under secrets/env by variable name, the state reads who from the service, and the token is never in the answer', async () => {
  const d = byName('Discord');
  const seen = [];
  d.setFetcher(async (req, tok) => { seen.push({ req, tok }); return { ok: true, status: 200, body: { username: 'kittybot' } }; });
  // Not shaped like a real Discord token on purpose: GitHub's push protection
  // refuses a commit carrying one, fake or not (it did, 2026-08-24 21:30).
  const token = 'fake-discord-token-for-this-test-0123456789';
  const st = await d.connect(token);
  assert.equal(st.connected, true); assert.equal(st.who, 'kittybot'); assert.equal(st.refused, undefined);
  assert.ok(!JSON.stringify(st).includes(token), 'the token came back in the state');
  const file = path.join(DIR, 'DISCORD_BOT_TOKEN');
  assert.equal(fs.readFileSync(file, 'utf8'), token + '\n');
  if (!NO_POSIX_MODES) assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(seen[0].req.headers.Authorization, 'Bot ' + token, 'Discord wants Bot, not Bearer');
  assert.equal((await d.state()).who, 'kittybot', 'the state is read from the service, with the held token');
  await d.forget();
  assert.ok(!fs.existsSync(file)); assert.equal((await d.state()).held, false);
  d.setFetcher(null);
});

test('a token the service rejects is not stored and the door says the service did not accept it; an unreachable service says so', async () => {
  const d = byName('Brave Search');
  d.setFetcher(async () => ({ ok: false, status: 401, body: null }));
  const r = await d.connect('bsa_0123456789abcdef0123456789abcdef');
  assert.equal(r.refused, 'Brave Search did not accept that token');
  assert.ok(!fs.existsSync(path.join(DIR, 'BRAVE_API_KEY')));
  d.setFetcher(async () => { throw new Error('ENOTFOUND'); });
  const r2 = await d.connect('bsa_0123456789abcdef0123456789abcdef');
  assert.match(r2.refused, /could not reach Brave Search/);
  d.setFetcher(null);
});

test('a POST verify carries the body and a JSON content type, and a GraphQL who is read from data.viewer', async () => {
  const d = byName('Fly.io');
  let got = null;
  d.setFetcher(async (req) => { got = req; return { ok: true, status: 200, body: { data: { viewer: { email: 'her@example.com' } } } }; });
  const st = await d.connect('fo1_0123456789abcdef0123456789abcdef');
  assert.equal(got.method, 'POST'); assert.deepEqual(got.body, { query: '{ viewer { email } }' });
  assert.equal(st.who, 'her@example.com');
  await d.forget(); d.setFetcher(null);
});

/* 🛑 #1787: THE MODE ASSERTION IN THE STORING TEST ABOVE PASSES WHETHER OR NOT THIS
   IS FIXED. Both shapes end at 0600. The old one wrote the credential into a
   pre-existing 0644 file, where the `mode:` option is silently IGNORED, and
   chmodded afterwards, so the secret bytes sat readable in between. No end-state
   assertion can separate them; the INODE can, because `rename` replaces it and a
   write in place reuses it.
   ⚠️ Verified by reverting this call site to the old shape: with only the tests
   that existed before this arm, everything stayed green. */
test('#1787: a pre-existing loose token file is REPLACED, not rewritten in place', async () => {
  const d = byName('Discord');
  const file = path.join(DIR, 'DISCORD_BOT_TOKEN');
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(file, 'OLD-TOKEN\n');
  fs.chmodSync(file, 0o644);
  if (!NO_POSIX_MODES) {
    assert.equal(fs.statSync(file).mode & 0o777, 0o644,
      'the loose plant did not take, so this arm would pass without the fix');
  }
  const inodeBefore = fs.statSync(file, { bigint: true }).ino;   // exact: an NTFS id past 2^53 rounds as a number, and two files can read the same (kosmos#9459)

  d.setFetcher(async () => ({ ok: true, status: 200, body: { username: 'kittybot' } }));
  const token = 'fake-discord-token-for-the-1787-arm-0123456789';
  try {
    const st = await d.connect(token);
    assert.equal(st.connected, true, 'the connect failed, so nothing was tested');
    assert.notEqual(fs.statSync(file, { bigint: true }).ino, inodeBefore,
      'the credential was written IN PLACE into the pre-existing loose file: same inode '
      + 'means no rename, so the token bytes were on disk at 0644 before the chmod');
    if (!NO_POSIX_MODES) assert.equal(fs.statSync(file).mode & 0o777, 0o600, 'the credential was left loose');
  } finally {
    /* Restore on EVERY path: a failing assertion above would leave a stored token
       and a live fetcher for whatever test runs next. */
    d.setFetcher(null);
    await d.forget();
  }
});

/* 🛑 A WRITER THROW MUST COME BACK AS A REFUSAL, NOT PROPAGATE. The route's
   `.catch(() => …)` in server.js DISCARDS the error and answers "we could not read
   that request", so without this the operator is told their paste was unreadable on
   a token the service just verified. Pins the SENTENCE: a verify failure also sets
   `refused`, so a truthiness check would pass while the bug is live. */
test('#1787: a writer throw comes back as a refusal, not an unreadable-request error', async () => {
  const d = byName('Discord');
  const securewrite = require('./securewrite');
  const realWriteSecret = securewrite.writeSecret;
  securewrite.writeSecret = () => {
    const e = new Error('refusing to write a secret through a symlink at /x');
    e.code = 'ERR_KOSMOS_SYMLINK'; // the writer's own code since iteration 7, not the kernel's ELOOP
    throw e;
  };
  d.setFetcher(async () => ({ ok: true, status: 200, body: { username: 'kittybot' } }));
  let st = null;
  let threw = null;
  try {
    st = await d.connect('fake-discord-token-for-the-throw-arm-0123456789');
  } catch (e) {
    threw = e;
  } finally {
    securewrite.writeSecret = realWriteSecret;
    d.setFetcher(null);
  }

  assert.equal(threw, null, 'connect() threw instead of refusing');
  assert.match(String((st && st.refused) || ''), /could not save the token/,
    'the write failure was not reported as a refusal');
  /* Pins the FIXTURE (no prior token on disk), not the contract; see the cloudflare
     arm of the same name. */
  assert.equal(st.connected, false, 'a failed write reported as connected');
});

/* #7750: the two media doors. Replicate's who is the account username; ElevenLabs answers no
   username or email, so its who is the first name, and a key it refuses for a missing permission
   comes back with the service's own reason (a restricted key can leave out the read this check
   uses, and "did not accept that token" alone would send the person looking for a wrong key). */
test('#7750: Replicate reads who from username with a Bearer token; ElevenLabs reads first_name with xi-api-key and passes its refusal reason through', async () => {
  const r = byName('Replicate');
  let got = null;
  r.setFetcher(async (req) => { got = req; return { ok: true, status: 200, body: { type: 'user', username: 'maker', name: 'A Maker' } }; });
  const st = await r.connect('r8_0123456789abcdef0123456789abcdef');
  assert.equal(got.url, 'https://api.replicate.com/v1/account');
  assert.equal(got.headers.Authorization, 'Bearer r8_0123456789abcdef0123456789abcdef');
  assert.equal(st.who, 'maker');
  await r.forget();
  r.setFetcher(async () => ({ ok: true, status: 200, body: { type: 'user' } }));
  assert.equal((await r.connect('r8_0123456789abcdef0123456789abcdef')).refused, 'Replicate did not say whose token that is', 'a 200 with no username is not proof of an account');
  r.setFetcher(async () => ({ ok: false, status: 401, body: { detail: 'Invalid token.' } }));
  assert.equal((await r.connect('r8_0123456789abcdef0123456789abcdef')).refused, 'Replicate did not accept that token');
  r.setFetcher(null);

  const e = byName('ElevenLabs');
  e.setFetcher(async (req) => { got = req; return { ok: true, status: 200, body: { user_id: 'u1', first_name: 'Sam', workspace_id: 'w1' } }; });
  const st2 = await e.connect('sk_0123456789abcdef0123456789abcdef');
  assert.equal(got.url, 'https://api.elevenlabs.io/v1/user');
  assert.equal(got.headers['xi-api-key'], 'sk_0123456789abcdef0123456789abcdef');
  assert.equal(st2.who, 'Sam');
  await e.forget();
  e.setFetcher(async () => ({ ok: false, status: 401, body: { detail: { status: 'missing_permissions', message: 'The API key you used is missing the permission user_read to execute this operation.' } } }));
  const no = await e.connect('sk_0123456789abcdef0123456789abcdef');
  assert.equal(no.refused, 'ElevenLabs did not accept that token: The API key you used is missing the permission user_read to execute this operation.');
  assert.ok(!fs.existsSync(path.join(DIR, 'ELEVENLABS_API_KEY')));
  e.setFetcher(async () => ({ ok: true, status: 200, body: { workspace_id: 'w1' } }));
  assert.equal((await e.connect('sk_0123456789abcdef0123456789abcdef')).refused, 'ElevenLabs did not say whose key that is', 'a 200 with no user_id is not proof of an account');
  e.setFetcher(async () => ({ ok: false, status: 401, body: { detail: 'Invalid API key' } }));
  assert.equal((await e.connect('sk_0123456789abcdef0123456789abcdef')).refused, 'ElevenLabs did not accept that token: Invalid API key');
  e.setFetcher(async () => ({ ok: false, status: 429, body: { detail: { message: 'Too many concurrent requests.' } } }));
  assert.equal((await e.connect('sk_0123456789abcdef0123456789abcdef')).refused, 'ElevenLabs answered 429: Too many concurrent requests.');
  e.setFetcher(async () => ({ ok: false, status: 401, body: null }));
  assert.equal((await e.connect('sk_0123456789abcdef0123456789abcdef')).refused, 'ElevenLabs did not accept that token');
  e.setFetcher(null);
});
