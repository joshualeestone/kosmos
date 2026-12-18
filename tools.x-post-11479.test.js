'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
// kosmos#11479: tools/x-post.js against a fake X and a fake callback. No network, no real credentials.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const x = require('./tools/x-post.js');
const SKIP_LINK = require('./test-support/skip-on-win32').skipOnWin32('a file symlink needs Developer Mode or admin on Windows');

function credsFile(extra = '') {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'xpost-'));
  const f = path.join(d, 'creds.env');
  fs.writeFileSync(f, '# secret-map: v1\n# purpose: test\nX_CLIENT_ID=cid\nX_CLIENT_SECRET=csecret\n' + extra, { mode: 0o600 });
  return f;
}
const res = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });

test('authorize: the link carries S256 PKCE and the registered callback, never the verifier', async () => {
  const f = credsFile();
  const said = [];
  let link = null; let tokenForm = null; let takes = 0;
  const fetchFn = async (url, opts) => {
    if (url.endsWith('/api/x-callback')) { takes += 1; return takes < 3 ? res(404, { waiting: true }) : res(200, { code: 'thecode' }); }
    if (url.endsWith('/oauth2/token')) {
      assert.equal(opts.headers.authorization, 'Basic ' + Buffer.from('cid:csecret').toString('base64'));
      tokenForm = new URLSearchParams(opts.body); return res(200, { access_token: 'at', refresh_token: 'rt-1', scope: x.SCOPES });
    }
    if (url.endsWith('/users/me')) { assert.equal(opts.headers.authorization, 'Bearer at'); return res(200, { data: { username: 'installkosmos' } }); }
    throw new Error('unexpected ' + url);
  };
  await x.authorize(f, { fetchFn, say: (s) => { said.push(s); if (s.startsWith('https://x.com/')) link = new URL(s); }, sleep: async () => {}, pollMs: 0 });
  assert.equal(link.searchParams.get('redirect_uri'), 'https://installkosmos.com/x-callback');
  assert.equal(link.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(link.searchParams.get('scope'), 'tweet.read tweet.write users.read offline.access');
  assert.match(link.searchParams.get('state'), /^[A-Za-z0-9_-]{43}$/);
  // The challenge is sha256 of the verifier the exchange sent, and the verifier is not in the link.
  const verifier = tokenForm.get('code_verifier');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  assert.equal(link.searchParams.get('code_challenge'), challenge);
  assert.ok(!link.toString().includes(verifier));
  assert.equal(tokenForm.get('code'), 'thecode');
  assert.equal(tokenForm.get('grant_type'), 'authorization_code');
  assert.equal(x.readCreds(f).X_REFRESH_TOKEN, 'rt-1');
  assert.match(fs.readFileSync(f, 'utf8'), /^# secret-map: v1\n/);
  if (process.platform !== 'win32') assert.equal(fs.statSync(f).mode & 0o777, 0o600);   // Windows has no POSIX modes
  assert.ok(!said.join('\n').includes('rt-1') && !said.join('\n').includes('thecode'), 'nothing secret is printed');
});

test('authorize: X refusing the sign-in, and a stale code, both stop with words', async () => {
  const f = credsFile();
  await assert.rejects(x.authorize(f, { fetchFn: async () => res(200, { error: 'access_denied' }), say: () => {}, sleep: async () => {} }), /did not go ahead: access_denied/);
  await assert.rejects(x.authorize(f, { fetchFn: async () => res(410, { error: 'expired' }), say: () => {}, sleep: async () => {} }), /went stale/);
  assert.equal(x.readCreds(f).X_REFRESH_TOKEN, undefined);
});

test('post: refuses without an approver, before any network call', async () => {
  const f = credsFile('X_REFRESH_TOKEN=rt-1\n');
  const t = path.join(path.dirname(f), 'p.txt'); fs.writeFileSync(t, 'hello');
  let called = 0;
  await assert.rejects(x.post(f, t, '', { fetchFn: async () => { called += 1; return res(200, {}); }, say: () => {} }), /approved-by/);
  assert.equal(called, 0);
});

test('post: saves the rotated refresh token even when the post itself fails', async () => {
  const f = credsFile('X_REFRESH_TOKEN=rt-1\n');
  const t = path.join(path.dirname(f), 'p.txt'); fs.writeFileSync(t, 'hello from Kosmos\n');
  const fetchFn = async (url, opts) => {
    if (url.endsWith('/oauth2/token')) { assert.equal(new URLSearchParams(opts.body).get('refresh_token'), 'rt-1'); return res(200, { access_token: 'at', refresh_token: 'rt-2' }); }
    return res(403, { title: 'Forbidden' });
  };
  await assert.rejects(x.post(f, t, 'Josh', { fetchFn, say: () => {} }), /HTTP 403 Forbidden/);
  assert.equal(x.readCreds(f).X_REFRESH_TOKEN, 'rt-2');
});

test('post: posts the trimmed text and prints only the id', async () => {
  const f = credsFile('X_REFRESH_TOKEN=rt-1\n');
  const t = path.join(path.dirname(f), 'p.txt'); fs.writeFileSync(t, 'hello from Kosmos\n\n');
  const said = []; let sent = null;
  const fetchFn = async (url, opts) => {
    if (url.endsWith('/oauth2/token')) return res(200, { access_token: 'at', refresh_token: 'rt-2' });
    assert.equal(opts.headers.authorization, 'Bearer at');
    sent = JSON.parse(opts.body); return res(201, { data: { id: '123' } });
  };
  assert.equal(await x.post(f, t, 'Josh', { fetchFn, say: (s) => said.push(s) }), '123');
  assert.deepEqual(sent, { text: 'hello from Kosmos' });
  assert.deepEqual(said, ['posted 123 (approved by Josh)']);
});

test('post: refuses a post over 280 characters', async () => {
  const f = credsFile('X_REFRESH_TOKEN=rt-1\n');
  const t = path.join(path.dirname(f), 'p.txt'); fs.writeFileSync(t, 'a'.repeat(281));
  await assert.rejects(x.post(f, t, 'Josh', { fetchFn: async () => { throw new Error('no call'); }, say: () => {} }), /281 characters/);
});

test('writeCred refuses a value that could break the file', () => {
  const f = credsFile();
  assert.throws(() => x.writeCred(f, 'X_REFRESH_TOKEN', 'a\nX_CLIENT_ID=evil'), /unexpected characters/);
  assert.equal(x.readCreds(f).X_CLIENT_ID, 'cid');
});

test('writeCred keeps a standard-base64 token as X sent it', () => {
  const f = credsFile();
  x.writeCred(f, 'X_REFRESH_TOKEN', 'ab+cd/ef==');
  assert.equal(x.readCreds(f).X_REFRESH_TOKEN, 'ab+cd/ef==');
  assert.deepEqual(fs.readdirSync(path.dirname(f)), ['creds.env'], 'no temp file is left behind');
});

test('readCreds reads a CRLF file without a trailing carriage return', () => {
  const f = credsFile();
  fs.writeFileSync(f, 'X_CLIENT_ID=cid\r\nX_CLIENT_SECRET=s\r\n');
  assert.equal(x.readCreds(f).X_CLIENT_ID, 'cid');
});

test('authorize: a 503 is waited out, a 502 stops at once', async () => {
  const f = credsFile();
  let n = 0;
  const fetchFn = async (url) => {
    if (url.endsWith('/oauth2/token')) return res(200, { access_token: 'at', refresh_token: 'rt-1', scope: x.SCOPES });
    if (url.endsWith('/users/me')) return res(200, { data: { username: 'InstallKosmos' } });
    n += 1; return n === 1 ? res(503, {}) : res(200, { code: 'c' });
  };
  assert.equal(await x.authorize(f, { fetchFn, say: () => {}, sleep: async () => {} }), true);
  await assert.rejects(x.authorize(f, { fetchFn: async () => res(502, { error: 'unreadable' }), say: () => {}, sleep: async () => {} }), /answered HTTP 502/);
});

test('authorize: a wait that runs out says why, network or nobody', async () => {
  const f = credsFile();
  await assert.rejects(x.authorize(f, { fetchFn: async () => res(404, { waiting: true }), say: () => {}, sleep: async () => {}, waitMs: 5 }), /nobody used the link/);
  await assert.rejects(x.authorize(f, { fetchFn: async () => { throw new Error('offline'); }, say: () => {}, sleep: async () => {}, waitMs: 5 }), /could not be reached/);
});

test('authorize: a 200 without a code is refused, never sent to X', async () => {
  const f = credsFile();
  let tokenCalls = 0;
  const fetchFn = async (url) => { if (url.endsWith('/oauth2/token')) { tokenCalls += 1; return res(200, {}); } return res(200, {}); };
  await assert.rejects(x.authorize(f, { fetchFn, say: () => {}, sleep: async () => {} }), /without a code/);
  assert.equal(tokenCalls, 0);
});

test('a refused token call names X\'s error only, never the body', async () => {
  const f = credsFile('X_REFRESH_TOKEN=rt-1\n');
  const t = path.join(path.dirname(f), 'p.txt'); fs.writeFileSync(t, 'hi');
  const fetchFn = async () => res(400, { error: 'invalid_grant', error_description: 'token rt-1 is spent' });
  await assert.rejects(x.post(f, t, 'Josh', { fetchFn, say: () => {} }), (e) => /HTTP 400 invalid_grant$/.test(e.message) && !e.message.includes('rt-1'));
});

test('post: no answer to the post says the outcome is unknown, so nobody blindly posts twice', async () => {
  const f = credsFile('X_REFRESH_TOKEN=rt-1\n');
  const t = path.join(path.dirname(f), 'p.txt'); fs.writeFileSync(t, 'hi');
  const fetchFn = async (url) => { if (url.endsWith('/oauth2/token')) return res(200, { access_token: 'at', refresh_token: 'rt-2' }); throw new Error('timeout'); };
  await assert.rejects(x.post(f, t, 'Josh', { fetchFn, say: () => {} }), /may or may not be up/);
  assert.equal(x.readCreds(f).X_REFRESH_TOKEN, 'rt-2');
});

test('post: a rotated token that cannot be saved says the old one is spent', async () => {
  const f = credsFile('X_REFRESH_TOKEN=rt-1\n');
  const t = path.join(path.dirname(f), 'p.txt'); fs.writeFileSync(t, 'hi');
  let posted = 0;
  const fetchFn = async (url) => { if (url.endsWith('/oauth2/token')) return res(200, { access_token: 'at', refresh_token: 'has space' }); posted += 1; return res(201, { data: { id: '1' } }); };
  await assert.rejects(x.post(f, t, 'Josh', { fetchFn, say: () => {} }), /old one is spent/);
  assert.equal(posted, 0);
});

test('post: refuses with no refresh token yet, or an approver name with a newline', async () => {
  const f = credsFile();
  const t = path.join(path.dirname(f), 'p.txt'); fs.writeFileSync(t, 'hi');
  const fetchFn = async () => { throw new Error('no call expected'); };
  await assert.rejects(x.post(f, t, 'Josh', { fetchFn, say: () => {} }), /run authorize first/);
  await assert.rejects(x.post(f, t, 'Josh\nposted 999', { fetchFn, say: () => {} }), /control characters/);
});

test('authorize: refuses a creds file with no client secret before printing a link', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'xpost-'));
  const f = path.join(d, 'creds.env'); fs.writeFileSync(f, 'X_CLIENT_ID=cid\n');
  const said = [];
  await assert.rejects(x.authorize(f, { fetchFn: async () => res(404, {}), say: (s) => said.push(s) }), /X_CLIENT_SECRET/);
  assert.deepEqual(said, []);
});

test('writeCred replaces the file a link points at, and keeps the link', { skip: SKIP_LINK }, () => {
  const f = credsFile();
  const link = path.join(path.dirname(f), 'link.env');
  fs.symlinkSync(f, link);
  x.writeCred(link, 'X_REFRESH_TOKEN', 'rt-9');
  assert.ok(fs.lstatSync(link).isSymbolicLink());
  assert.equal(x.readCreds(f).X_REFRESH_TOKEN, 'rt-9');
});

function signInFetch(username) {
  return async (url) => {
    if (url.endsWith('/api/x-callback')) return res(200, { code: 'c' });
    if (url.endsWith('/oauth2/token')) return res(200, { access_token: 'at', refresh_token: 'rt-1', scope: x.SCOPES });
    if (url.endsWith('/users/me')) return res(200, { data: { username } });
    throw new Error('unexpected ' + url);
  };
}

test('authorize: an approval from another X account saves nothing', async () => {
  const f = credsFile();
  await assert.rejects(x.authorize(f, { fetchFn: signInFetch('someoneelse'), say: () => {}, sleep: async () => {} }), /approved by @someoneelse, not @InstallKosmos/);
  assert.equal(x.readCreds(f).X_REFRESH_TOKEN, undefined);
  const g = credsFile('X_EXPECTED_USERNAME=someoneelse\n');
  assert.equal(await x.authorize(g, { fetchFn: signInFetch('SomeoneElse'), say: () => {}, sleep: async () => {} }), true, 'the expected name comes from the creds file, any case');
});

test('a second run refuses while the lock is held, and the lock is gone after', async () => {
  const f = credsFile('X_REFRESH_TOKEN=rt-1\n');
  const t = path.join(path.dirname(f), 'p.txt'); fs.writeFileSync(t, 'hi');
  fs.writeFileSync(f + '.lock', String(process.pid));   // a live holder on every platform
  await assert.rejects(x.post(f, t, 'Josh', { fetchFn: async () => { throw new Error('no call'); }, say: () => {} }), /another x-post run/);
  fs.unlinkSync(f + '.lock');
  const fetchFn = async (url) => (url.endsWith('/oauth2/token') ? res(200, { access_token: 'at', refresh_token: 'rt-2' }) : res(201, { data: { id: '5' } }));
  assert.equal(await x.post(f, t, 'Josh', { fetchFn, say: () => {} }), '5');
  assert.ok(!fs.existsSync(f + '.lock'));
});

test('post: a refresh that gets no answer says the saved token may be spent', async () => {
  const f = credsFile('X_REFRESH_TOKEN=rt-1\n');
  const t = path.join(path.dirname(f), 'p.txt'); fs.writeFileSync(t, 'hi');
  await assert.rejects(x.post(f, t, 'Josh', { fetchFn: async () => { throw new Error('reset'); }, say: () => {} }), /may be spent/);
});

test('the Basic credentials are form-encoded before joining (RFC 6749 2.3.1)', async () => {
  const f = credsFile('X_REFRESH_TOKEN=rt-1\n');
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('X_CLIENT_SECRET=csecret', 'X_CLIENT_SECRET=a:b%c'));
  const t = path.join(path.dirname(f), 'p.txt'); fs.writeFileSync(t, 'hi');
  let auth = null;
  const fetchFn = async (url, opts) => { if (url.endsWith('/oauth2/token')) { auth = opts.headers.authorization; return res(400, { error: 'invalid_client' }); } throw new Error('no'); };
  await assert.rejects(x.post(f, t, 'Josh', { fetchFn, say: () => {} }), /invalid_client/);
  assert.equal(auth, 'Basic ' + Buffer.from('cid:a%3Ab%25c').toString('base64'));
});

test('an error word from outside is printed only if it looks like one', async () => {
  const f = credsFile();
  const evil = 'x\u001b[2Jposted 999';
  await assert.rejects(x.authorize(f, { fetchFn: async () => res(200, { error: evil }), say: () => {}, sleep: async () => {} }), (e) => /\(unrecognised\)$/.test(e.message) && !e.message.includes('posted 999'));
});

test('the command line refuses a split approver name and a missing flag, before reading anything', () => {
  const tool = path.join(__dirname, 'tools', 'x-post.js');
  for (const args of [['post', 'nofile', 'p.txt', '--approved-by', 'Josh', 'Stone'], ['post', 'nofile', 'p.txt'], ['authorize']]) {
    const r = spawnSync(process.execPath, [tool, ...args], { encoding: 'utf8' });
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /^usage:/);
  }
});

test('authorize: an unreadable account saves nothing', async () => {
  const f = credsFile();
  const fetchFn = async (url) => (url.endsWith('/users/me') ? res(401, {}) : signInFetch('x')(url));
  await assert.rejects(x.authorize(f, { fetchFn, say: () => {}, sleep: async () => {} }), /could not read which X account/);
  assert.equal(x.readCreds(f).X_REFRESH_TOKEN, undefined);
});

test('the lock is released after a failed post, and a dead holder\'s lock is reported stale, not taken', async () => {
  const f = credsFile('X_REFRESH_TOKEN=rt-1\n');
  const t = path.join(path.dirname(f), 'p.txt'); fs.writeFileSync(t, 'hi');
  await assert.rejects(x.post(f, t, 'Josh', { fetchFn: async () => res(400, { error: 'invalid_grant' }), say: () => {} }), /invalid_grant/);
  assert.ok(!fs.existsSync(f + '.lock'));
  const dead = spawnSync(process.execPath, ['-e', 'console.log(process.pid)'], { encoding: 'utf8' }).stdout.trim();
  fs.writeFileSync(f + '.lock', dead);
  await assert.rejects(x.post(f, t, 'Josh', { fetchFn: async () => { throw new Error('no call'); }, say: () => {} }), /stale .* no longer running: delete that file/);
  assert.ok(fs.existsSync(f + '.lock'), 'a stale lock is left for a person, never removed by the tool');
});

test('post: X giving no new refresh token keeps the old one; a 429 is a refusal', async () => {
  const f = credsFile('X_REFRESH_TOKEN=rt-1\n');
  const t = path.join(path.dirname(f), 'p.txt'); fs.writeFileSync(t, 'hi');
  const fetchFn = async (url) => (url.endsWith('/oauth2/token') ? res(200, { access_token: 'at' }) : res(429, { title: 'Too Many Requests' }));
  await assert.rejects(x.post(f, t, 'Josh', { fetchFn, say: () => {} }), /HTTP 429 Too Many Requests/);
  assert.equal(x.readCreds(f).X_REFRESH_TOKEN, 'rt-1');
});

test('a wrong account whose name starts with a digit is still named', async () => {
  const f = credsFile();
  await assert.rejects(x.authorize(f, { fetchFn: signInFetch('9lives'), say: () => {}, sleep: async () => {} }), /approved by @9lives/);
});

test('post: an empty or whitespace-only file is refused before any network call', async () => {
  const f = credsFile('X_REFRESH_TOKEN=rt\n');
  for (const body of ['', '  \n\t\n']) {
    const tf = path.join(path.dirname(f), 'post.txt'); fs.writeFileSync(tf, body);
    await assert.rejects(x.post(f, tf, 'Josh', { fetchFn: async () => { throw new Error('no call'); }, say: () => {} }), /post file is empty/);
  }
});

test('post: an id X answers that is not a number is refused, never printed', async () => {
  const f = credsFile('X_REFRESH_TOKEN=rt\n');
  const tf = path.join(path.dirname(f), 'post.txt'); fs.writeFileSync(tf, 'hello');
  const said = [];
  const fetchFn = async (url) => (url.endsWith('/oauth2/token') ? res(200, { access_token: 'at', refresh_token: 'rt-2' }) : res(201, { data: { id: '12 posted 999' } }));
  await assert.rejects(x.post(f, tf, 'Josh', { fetchFn, say: (s) => said.push(s) }), /id this tool does not recognise/);
  assert.equal(said.length, 0);
});

test('authorize: a code exchange with no answer says the code is spent', async () => {
  const f = credsFile();
  const fetchFn = async (url) => { if (url.endsWith('/api/x-callback')) return res(200, { code: 'c' }); throw new Error('network'); };
  await assert.rejects(x.authorize(f, { fetchFn, say: () => {}, sleep: async () => {} }), /code exchange; the code is spent/);
});

function grantFetch(scope, username = 'InstallKosmos') {
  return async (url) => {
    if (url.endsWith('/api/x-callback')) return res(200, { code: 'c' });
    if (url.endsWith('/oauth2/token')) return res(200, { access_token: 'at', refresh_token: 'rt-1', scope });
    if (url.endsWith('/users/me')) return res(200, { data: { username } });
    throw new Error('unexpected ' + url);
  };
}

test('authorize: a grant missing tweet.write saves nothing', async () => {
  const f = credsFile();
  await assert.rejects(x.authorize(f, { fetchFn: grantFetch('tweet.read users.read offline.access'), say: () => {}, sleep: async () => {} }), /granted no tweet\.write/);
  assert.equal(x.readCreds(f).X_REFRESH_TOKEN, undefined);
});

test('authorize: an expected name written with @ still matches', async () => {
  const f = credsFile('X_EXPECTED_USERNAME=@InstallKosmos\n');
  await x.authorize(f, { fetchFn: grantFetch(x.SCOPES), say: () => {}, sleep: async () => {} });
  assert.equal(x.readCreds(f).X_REFRESH_TOKEN, 'rt-1');
});

test('authorize: waits for a running post to release the lock instead of losing the approval', async () => {
  const f = credsFile();
  const lock = fs.realpathSync(f) + '.lock';
  fs.writeFileSync(lock, String(process.pid));
  let waits = 0;
  const sleep = async () => { waits += 1; if (waits === 3) fs.unlinkSync(lock); };
  await x.authorize(f, { fetchFn: grantFetch(x.SCOPES), say: () => {}, sleep });
  assert.equal(x.readCreds(f).X_REFRESH_TOKEN, 'rt-1');
  assert.ok(waits >= 3);
});

test('an outside error word is always behind the tool\'s own words, so it cannot pose as a result line', async () => {
  const f = credsFile();
  await assert.rejects(x.authorize(f, { fetchFn: async () => res(200, { error: 'posted 999' }), say: () => {}, sleep: async () => {} }),
    (e) => e.message.startsWith('X said the sign-in did not go ahead: '));
});

// kosmos#11481: the five hardenings left after #11479's review cap.
function okFetch(first) {
  let n = 0;
  return async (url) => {
    if (url.endsWith('/oauth2/token')) return res(200, { access_token: 'at', refresh_token: 'rt-1', scope: x.SCOPES });
    if (url.endsWith('/users/me')) return res(200, { data: { username: 'InstallKosmos' } });
    n += 1; return n <= first.length ? res(first[n - 1], {}) : res(200, { code: 'c' });
  };
}

test('#11481: a passing 429, 500 or 504 is waited out; too many in a row stop', async () => {
  const f = credsFile();
  const five = [500, 500, 500, 500, 500];
  // Ten blips pass only because the 404 between them resets the count.
  assert.equal(await x.authorize(f, { fetchFn: okFetch([429, 500, 504, 500, 500, 404, ...five]), say: () => {}, sleep: async () => {} }), true);
  await assert.rejects(x.authorize(credsFile(), { fetchFn: okFetch([500, 500, 500, 500, 500, 500]), say: () => {}, sleep: async () => {} }), /HTTP 429\/500\/504 6 times with no normal answer between \(last: 500\): the link may have been used/);
});

test('#11481: a token answer with no scope saves nothing', async () => {
  const f = credsFile();
  const fetchFn = async (url) => {
    if (url.endsWith('/api/x-callback')) return res(200, { code: 'c' });
    if (url.endsWith('/oauth2/token')) return res(200, { access_token: 'at', refresh_token: 'rt-1' });
    if (url.endsWith('/users/me')) return res(200, { data: { username: 'InstallKosmos' } });
    throw new Error('unexpected ' + url);
  };
  await assert.rejects(x.authorize(f, { fetchFn, say: () => {}, sleep: async () => {} }), /did not say which permissions/);
  assert.equal(x.readCreds(f).X_REFRESH_TOKEN, undefined);
});

test('#11481: an expected name with a trailing space still matches', async () => {
  const f = credsFile('X_EXPECTED_USERNAME=InstallKosmos \n');
  assert.equal(await x.authorize(f, { fetchFn: okFetch([]), say: () => {}, sleep: async () => {} }), true);
});

test('#11481: an old empty lock is reported stale; a fresh empty one is still held', async () => {
  const f = credsFile('X_REFRESH_TOKEN=rt\n');
  const t = path.join(path.dirname(f), 'post.txt'); fs.writeFileSync(t, 'hi');
  const lock = fs.realpathSync(f) + '.lock';
  const nofetch = async () => { throw new Error('no call'); };
  fs.writeFileSync(lock, '');
  await assert.rejects(x.post(f, t, 'Josh', { fetchFn: nofetch, say: () => {} }), /another x-post run/);
  const old = new Date(Date.now() - 60000); fs.utimesSync(lock, old, old);
  await assert.rejects(x.post(f, t, 'Josh', { fetchFn: nofetch, say: () => {} }), /stale .* stopped before writing its pid/);
});

test('#11481: a leading BOM is not sent', async () => {
  const f = credsFile('X_REFRESH_TOKEN=rt\n');
  const t = path.join(path.dirname(f), 'post.txt'); fs.writeFileSync(t, '\uFEFFhello');
  let sent = null;
  const fetchFn = async (url, opts) => { if (url.endsWith('/oauth2/token')) return res(200, { access_token: 'at', refresh_token: 'rt-2' }); sent = JSON.parse(opts.body).text; return res(201, { data: { id: '7' } }); };
  assert.equal(await x.post(f, t, 'Josh', { fetchFn, say: () => {} }), '7');
  assert.equal(sent, 'hello');
});

test('#11481: a blank expected name falls back to the default account', async () => {
  const f = credsFile('X_EXPECTED_USERNAME=   \n');
  assert.equal(await x.authorize(f, { fetchFn: okFetch([]), say: () => {}, sleep: async () => {} }), true);
});

test('#11481: the wait backs off while the callback errors, and returns to the poll after', async () => {
  const waits = [];
  assert.equal(await x.authorize(credsFile(), { fetchFn: okFetch([429, 500, 404]), say: () => {}, sleep: async (ms) => { waits.push(ms); }, pollMs: 2000 }), true);
  assert.deepEqual(waits, [2000, 4000, 2000]);
});

test('#11481: a thrown request between callback errors neither counts nor resets them', async () => {
  // 500, throw, then five more 500s: six errors in a row (the throw is not counted, and it does not reset).
  let n = 0;
  const fetchFn = async () => { n += 1; if (n === 2) throw new Error('network'); return res(500, {}); };
  await assert.rejects(x.authorize(credsFile(), { fetchFn, say: () => {}, sleep: async () => {} }), /6 times with no normal answer between/);
  assert.equal(n, 7);
});

test('#11481: a wait that ends after callback errors names the lost answer, not only nobody', async () => {
  let n = 0;
  const fetchFn = async () => { n += 1; return res(n === 1 ? 500 : 404, {}); };
  await assert.rejects(x.authorize(credsFile(), { fetchFn, say: () => {}, sleep: async () => {}, waitMs: 5 }), /lost answer took it: 1 try failed or errored/);
});

test('#11481: a 429 is not counted as a possibly lost answer; a space after the @ is ignored', async () => {
  let n = 0;
  const fetchFn = async () => { n += 1; return res(n === 1 ? 429 : 404, {}); };
  await assert.rejects(x.authorize(credsFile(), { fetchFn, say: () => {}, sleep: async () => {}, waitMs: 5 }), (e) => /nobody used the link\)/.test(e.message));
  assert.ok(n >= 1, 'the 429 was actually answered');
  assert.equal(await x.authorize(credsFile('X_EXPECTED_USERNAME=@ InstallKosmos\n'), { fetchFn: okFetch([]), say: () => {}, sleep: async () => {} }), true);
});

test('#11481: the first 500 or 504 says at once that the link may need starting again', async () => {
  const said = [];
  assert.equal(await x.authorize(credsFile(), { fetchFn: okFetch([429, 500, 504]), say: (s) => said.push(s), sleep: async () => {} }), true);
  assert.equal(said.filter((s) => /callback answered HTTP 500; if no code arrives/.test(s)).length, 1);
  assert.equal(said.filter((s) => /callback answered HTTP/.test(s)).length, 1, 'said once, not for the 429 or the 504');
});
