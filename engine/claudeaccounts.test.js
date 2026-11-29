'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

const ca = require('./claudeaccounts');
const NO_POSIX_MODES = require('../test-support/skip-on-win32').skipOnWin32('it checks POSIX file modes, which Windows does not keep');   // kosmos#8378
const NO_QUOTE_IN_NAME = require('../test-support/skip-on-win32').skipOnWin32('it makes a folder whose name holds a double quote, which Windows does not allow; the Windows helper form is run through cmd.exe by the kosmos#9277 test below');   // kosmos#8378

const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-claude-apikey-2420-'));
test.after(() => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });
test.afterEach(() => ca.setFetcher(null));

function freshDir(name) {
  const d = nodePath.join(SANDBOX, name);
  fs.mkdirSync(d, { recursive: true });
  return d;
}

test('keyProblem: empty / whitespace / too-short are refused in words; a plausible key passes', () => {
  assert.equal(ca.keyProblem(''), 'paste the key first');
  assert.equal(ca.keyProblem('   '), 'paste the key first');
  assert.match(ca.keyProblem('sk-ant with a space'), /no spaces/);
  assert.match(ca.keyProblem('short'), /too short/);
  assert.equal(ca.keyProblem('sk-ant-api03-' + 'x'.repeat(40)), null, 'a plausible key has no shape complaint');
});

test('validateLive asymmetry: 200 CONNECTED, authentication_error NONE, other-401 UNKNOWN, unreachable UNKNOWN', async () => {
  ca.setFetcher(async () => ({ status: 200, body: { data: [] } }));
  assert.equal((await ca.validateLive('sk-ant-good')).state, ca.STATE.CONNECTED);

  ca.setFetcher(async () => ({ status: 401, body: { error: { type: 'authentication_error' } } }));
  assert.equal((await ca.validateLive('sk-ant-bad')).state, ca.STATE.NONE, 'a positively-attributed bad key is NONE');

  // A 401 WITHOUT authentication_error (e.g. a permissions/scoping refusal) must NOT be
  // guessed as a dead key -- the same asymmetry openaiaccounts.checkLive keeps.
  ca.setFetcher(async () => ({ status: 401, body: { error: { type: 'permission_error' } } }));
  assert.equal((await ca.validateLive('sk-ant-scoped')).state, ca.STATE.UNKNOWN, 'a non-attributed 401 is UNKNOWN, never a guessed NONE');

  ca.setFetcher(async () => ({ status: 0, unreachable: true, because: 'we could not reach Anthropic to check whether this key still works' }));
  assert.equal((await ca.validateLive('sk-ant-x')).state, ca.STATE.UNKNOWN, 'unreachable is UNKNOWN, never NONE');
});

test('askModels sends x-api-key AND the required anthropic-version, and never the Authorization bearer shape', async () => {
  let seen = null;
  ca.setFetcher(async (url, init) => { seen = { url, headers: init.headers }; return { status: 200, body: {} }; });
  await ca.validateLive('sk-ant-probe');
  assert.equal(seen.headers['x-api-key'], 'sk-ant-probe');
  assert.ok(seen.headers['anthropic-version'], 'anthropic-version is required by the API; a call without it is a 400, not a key verdict');
  assert.equal(seen.headers.authorization, undefined, 'Anthropic uses x-api-key, not a Bearer Authorization header');
});

test('storeKey writes mode 0600 without a trailing newline, and readKey round-trips it', { skip: NO_POSIX_MODES }, () => {
  const dir = freshDir('store1');
  ca.storeKey(dir, '  sk-ant-secret-123  ');
  const mode = fs.statSync(ca.keyFile(dir)).mode & 0o777;
  assert.equal(mode, 0o600, 'the key file must be owner-only (0600)');
  assert.equal(fs.readFileSync(ca.keyFile(dir), 'utf8'), 'sk-ant-secret-123', 'stored trimmed, no trailing newline, so apiKeyHelper prints exactly the key');
});

test('apiKeyHelperCommand is shell-safe against a home path with metacharacters, and resolves to exactly the key', { skip: NO_QUOTE_IN_NAME }, () => {
  // A home dir carrying $, backtick, ", space and a single quote: the label is
  // sanitized by prepare, but homeDir() is interpolated too, so the command must
  // not let any of these break out. The command must still cat exactly the key.
  const hostile = freshDir(nodePath.join('h$(touch PWNED)`x`"q\'z', 'acct'));
  ca.storeKey(hostile, 'sk-ant-metachar-key');
  const cmd = ca.apiKeyHelperCommand(hostile);
  const out = require('node:child_process').execSync(cmd, { encoding: 'utf8', cwd: SANDBOX });
  assert.equal(out, 'sk-ant-metachar-key', 'the helper resolves to exactly the key despite metacharacters in the path');
  assert.equal(fs.existsSync(nodePath.join(SANDBOX, 'PWNED')), false, 'no command substitution executed: the path never breaks out of the single quotes');
});

/* kosmos#9277: on Windows, Claude Code runs the helper through cmd.exe (measured on windows-latest with Git Bash
   installed and without it), which has no cat and does not read single quotes. */
test('kosmos#9277: the helper is cat in single quotes off Windows and cmd type in double quotes on Windows', () => {
  const dir = freshDir('form9277');
  const file = nodePath.join(dir, '.kosmos-claude-apikey');
  assert.equal(ca.apiKeyHelperCommand(dir, { platform: 'darwin' }), "cat '" + file + "'");
  assert.equal(ca.apiKeyHelperCommand(dir, { platform: 'linux' }), "cat '" + file + "'");
  assert.equal(ca.apiKeyHelperCommand(dir, { platform: 'win32' }), 'type "' + file + '"');
  assert.equal(ca.apiKeyHelperCommand(dir), process.platform === 'win32' ? 'type "' + file + '"' : "cat '" + file + "'", 'the default is this platform\'s form');
});

test('kosmos#9277: on this platform the helper, run through the default shell, prints exactly the key from a folder with a space and an ampersand', () => {
  // execSync's default shell is cmd.exe on Windows and /bin/sh elsewhere, as Claude Code's is on each. On Windows,
  // Git's folders leave PATH, as on a computer without Git: a CI runner's PATH has Git's cat.exe, which would let the
  // old cat form pass here while it fails for a person.
  const dir = freshDir(nodePath.join('a b&c', 'acct9277'));
  ca.storeKey(dir, 'sk-ant-9277-key');
  const env = { ...process.env };
  if (process.platform === 'win32') {
    const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') || 'PATH';
    env[key] = String(env[key] || '').split(';').filter((p) => !/[\\/]git[\\/]/i.test(p)).join(';');
    // If some other cat.exe is still on PATH (msys64, Cygwin), the old cat form would pass here: say so rather than pass.
    const where = require('node:child_process').spawnSync('where', ['cat'], { env, encoding: 'utf8' });
    assert.equal(where.status, 1, 'where must answer "not found" (1): a cat.exe still on PATH, or where not running, leaves this arm unable to tell the forms apart: ' + String(where.stdout || where.error || '').trim());
  }
  const out = require('node:child_process').execSync(ca.apiKeyHelperCommand(dir), { encoding: 'utf8', cwd: SANDBOX, env });
  assert.equal(out, 'sk-ant-9277-key');
  if (process.platform === 'win32') {
    // CONTROL: under the same PATH, the old cat form gives no key, so this arm can tell the two forms apart.
    const old = require('node:child_process').spawnSync(ca.apiKeyHelperCommand(dir, { platform: 'linux' }), { shell: true, encoding: 'utf8', cwd: SANDBOX, env });
    assert.notEqual(String(old.stdout || ''), 'sk-ant-9277-key', 'the old cat form printed the key here, so this arm proves nothing');
    assert.notEqual(old.status, 0);
  }
});

test('kosmos#9277: rewireStaleHelper turns only the old Kosmos cat helper into the Windows form, and only on Windows', () => {
  const dir = freshDir('rewire9277');
  const settings = nodePath.join(dir, 'settings.json');
  const posix = ca.apiKeyHelperCommand(dir, { platform: 'linux' });
  fs.writeFileSync(settings, JSON.stringify({ apiKeyHelper: posix, hooks: { Stop: [] } }));
  assert.deepEqual(ca.rewireStaleHelper(settings, dir, { platform: 'linux' }), { rewired: false }, 'off Windows nothing changes');
  assert.equal(JSON.parse(fs.readFileSync(settings, 'utf8')).apiKeyHelper, posix);
  assert.deepEqual(ca.rewireStaleHelper(settings, dir, { platform: 'win32' }), { rewired: true });
  const obj = JSON.parse(fs.readFileSync(settings, 'utf8'));
  assert.equal(obj.apiKeyHelper, ca.apiKeyHelperCommand(dir, { platform: 'win32' }));
  assert.deepEqual(obj.hooks, { Stop: [] }, 'the other settings stay');
  assert.deepEqual(ca.rewireStaleHelper(settings, dir, { platform: 'win32' }), { rewired: false }, 'a second run changes nothing');
  // A helper the person wrote is theirs: never rewritten.
  fs.writeFileSync(settings, JSON.stringify({ apiKeyHelper: 'my-vault get claude' }));
  assert.deepEqual(ca.rewireStaleHelper(settings, dir, { platform: 'win32' }), { rewired: false });
  assert.equal(JSON.parse(fs.readFileSync(settings, 'utf8')).apiKeyHelper, 'my-vault get claude');
  // The old cat of THIS account's key file under another spelling of its path (case) is Kosmos's too: rewritten.
  fs.writeFileSync(settings, JSON.stringify({ apiKeyHelper: "cat '" + ca.keyFile(dir).toUpperCase() + "'" }));
  assert.deepEqual(ca.rewireStaleHelper(settings, dir, { platform: 'win32' }), { rewired: true });
  assert.equal(JSON.parse(fs.readFileSync(settings, 'utf8')).apiKeyHelper, ca.apiKeyHelperCommand(dir, { platform: 'win32' }));
  // A cat of ANOTHER account's key file is not this account's helper: left, so the account keeps the key it named.
  const other = freshDir('rewire9277other');
  ca.storeKey(other, 'sk-ant-9277-other');
  ca.storeKey(dir, 'sk-ant-9277-mine');
  const otherHelper = "cat '" + ca.keyFile(other) + "'";
  fs.writeFileSync(settings, JSON.stringify({ apiKeyHelper: otherHelper }));
  assert.deepEqual(ca.rewireStaleHelper(settings, dir, { platform: 'win32' }), { rewired: false });
  assert.equal(JSON.parse(fs.readFileSync(settings, 'utf8')).apiKeyHelper, otherHelper);
  // A cat of some other file is the person's: left.
  fs.writeFileSync(settings, JSON.stringify({ apiKeyHelper: "cat '" + nodePath.join(dir, 'my-key.txt') + "'" }));
  assert.deepEqual(ca.rewireStaleHelper(settings, dir, { platform: 'win32' }), { rewired: false });
  // A held lock (an agent launch writing its bypass consent) is answered busy, and the file is not written.
  fs.writeFileSync(settings, JSON.stringify({ apiKeyHelper: posix }));
  fs.mkdirSync(settings + '.lock');
  try {
    assert.deepEqual(ca.rewireStaleHelper(settings, dir, { platform: 'win32', waitMs: 0 }), { rewired: false, busy: true });
    assert.equal(JSON.parse(fs.readFileSync(settings, 'utf8')).apiKeyHelper, posix);
  } finally { fs.rmdirSync(settings + '.lock'); }
  // No settings file: nothing to rewrite, and none is made.
  const bare = freshDir('rewire9277b');
  assert.deepEqual(ca.rewireStaleHelper(nodePath.join(bare, 'settings.json'), bare, { platform: 'win32' }), { rewired: false });
  assert.equal(fs.existsSync(nodePath.join(bare, 'settings.json')), false);
});

test('kosmos#9277: rewireAllStale rewrites the API-key rows of an accounts.list() answer and counts what it left', () => {
  const stale = freshDir('all9277a');
  const theirs = freshDir('all9277b');
  const sub = freshDir('all9277c');
  const put = (d, helper) => fs.writeFileSync(nodePath.join(d, 'settings.json'), JSON.stringify({ apiKeyHelper: helper }));
  put(stale, ca.apiKeyHelperCommand(stale, { platform: 'linux' }));
  put(theirs, 'my-vault get claude');
  put(sub, ca.apiKeyHelperCommand(sub, { platform: 'linux' }));   // a subscription row: not an API-key account
  const rows = [
    { dir: stale, label: 'work', apiKey: true },
    { dir: theirs, label: 'own', apiKey: true },
    { dir: sub, label: 'sub', apiKey: false },
    null,
  ];
  assert.deepEqual(ca.rewireAllStale(rows, { platform: 'linux' }), { rewired: [], busy: 0, failed: 0 }, 'off Windows nothing');
  assert.deepEqual(ca.rewireAllStale(rows, { platform: 'win32' }), { rewired: ['work'], busy: 0, failed: 0 });
  assert.equal(JSON.parse(fs.readFileSync(nodePath.join(stale, 'settings.json'), 'utf8')).apiKeyHelper, ca.apiKeyHelperCommand(stale, { platform: 'win32' }));
  assert.equal(JSON.parse(fs.readFileSync(nodePath.join(theirs, 'settings.json'), 'utf8')).apiKeyHelper, 'my-vault get claude');
  assert.equal(JSON.parse(fs.readFileSync(nodePath.join(sub, 'settings.json'), 'utf8')).apiKeyHelper, ca.apiKeyHelperCommand(sub, { platform: 'linux' }), 'a row that is not an API-key account is left');
  assert.deepEqual(ca.rewireAllStale('not a list', { platform: 'win32' }), { rewired: [], busy: 0, failed: 0 });
});

test('kosmos#9277: rewireAtStart retries a busy account a minute later, with no wait, up to five more times, then says so', () => {
  const dir = freshDir('start9277');
  const settings = nodePath.join(dir, 'settings.json');
  fs.writeFileSync(settings, JSON.stringify({ apiKeyHelper: ca.apiKeyHelperCommand(dir, { platform: 'linux' }) }));
  const rows = () => [{ dir, label: 'work', apiKey: true }];
  const queued = [];
  const lines = [];
  const schedule = (fn, ms) => queued.push({ fn, ms });
  // Off Windows nothing runs.
  ca.rewireAtStart({ list: rows, schedule, log: (l) => lines.push(l), platform: 'linux' });
  assert.equal(queued.length + lines.length, 0);
  // Held lock: the first try is busy and schedules one retry a minute later.
  fs.mkdirSync(settings + '.lock');
  ca.rewireAtStart({ list: rows, schedule, log: (l) => lines.push(l), platform: 'win32' });
  assert.equal(queued.length, 1);
  assert.equal(queued[0].ms, 60 * 1000);
  // Still busy for every retry: five retries in all, then one line, and no sixth.
  for (let i = 0; i < 5; i += 1) queued.shift().fn();
  assert.equal(queued.length, 0, 'five retries and no more');
  assert.deepEqual(lines, ['key helper: 1 API-key account(s) could not be rewritten (busy or refused); the next start tries again']);
  // The lock goes: a new start rewrites the account at once.
  fs.rmdirSync(settings + '.lock');
  lines.length = 0;
  ca.rewireAtStart({ list: rows, schedule, log: (l) => lines.push(l), platform: 'win32' });
  assert.deepEqual(lines, ['key helper: rewrote 1 API-key account(s) for Windows']);
  assert.equal(queued.length, 0);
  assert.equal(JSON.parse(fs.readFileSync(settings, 'utf8')).apiKeyHelper, ca.apiKeyHelperCommand(dir, { platform: 'win32' }));
});

test('kosmos#9277: rewireAllStale counts an account whose rewrite threw as failed, and the rest still go', () => {
  const bad = freshDir('fail9277a');
  const good = freshDir('fail9277b');
  for (const d of [bad, good]) fs.writeFileSync(nodePath.join(d, 'settings.json'), JSON.stringify({ apiKeyHelper: ca.apiKeyHelperCommand(d, { platform: 'linux' }) }));
  // The save of the first account throws, as a disk that refuses the write would.
  const sw = require('./securewrite');
  const real = sw.writeSecret;
  sw.writeSecret = (file, ...rest) => {
    if (String(file).startsWith(bad)) throw Object.assign(new Error('refused'), { code: 'EPERM' });
    return real.call(sw, file, ...rest);
  };
  try {
    const r = ca.rewireAllStale([{ dir: bad, label: 'bad', apiKey: true }, { dir: good, label: 'good', apiKey: true }], { platform: 'win32' });
    assert.deepEqual(r, { rewired: ['good'], busy: 0, failed: 1 });
  } finally { sw.writeSecret = real; }
  assert.equal(JSON.parse(fs.readFileSync(nodePath.join(bad, 'settings.json'), 'utf8')).apiKeyHelper, ca.apiKeyHelperCommand(bad, { platform: 'linux' }), 'the refused account is left as it was');
});

test('kosmos#9277: server.js runs rewireAtStart at board start', () => {
  const src = fs.readFileSync(nodePath.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /claudeAccounts\.rewireAtStart\(\{/);
});

test('wireApiKeyHelper on a non-object settings.json replaces it with a fresh one carrying only the pointer', () => {
  const dir = freshDir('nonobj1');
  const settings = nodePath.join(dir, 'settings.json');
  fs.writeFileSync(settings, '[1,2,3]'); // an array is not a usable Claude Code settings object
  ca.storeKey(dir, 'sk-ant-nonobj');
  ca.wireApiKeyHelper(settings, dir);
  const obj = JSON.parse(fs.readFileSync(settings, 'utf8'));
  assert.equal(Array.isArray(obj), false, 'the array is replaced with an object');
  assert.equal(obj.apiKeyHelper, ca.apiKeyHelperCommand(dir), 'the fresh object carries the pointer');
});

test('the raw key is NEVER written into settings.json: wireApiKeyHelper stores only the print-the-file POINTER', () => {
  const dir = freshDir('wire1');
  const settings = nodePath.join(dir, 'settings.json');
  fs.writeFileSync(settings, JSON.stringify({ hooks: { SessionStart: [] } }, null, 2));
  ca.storeKey(dir, 'sk-ant-topsecret-should-never-appear');
  const r = ca.wireApiKeyHelper(settings, dir);
  assert.equal(r.wired, true);
  const raw = fs.readFileSync(settings, 'utf8');
  assert.ok(!raw.includes('sk-ant-topsecret'), 'the raw key must NEVER appear in settings.json -- only the apiKeyHelper command');
  const obj = JSON.parse(raw);
  assert.equal(obj.apiKeyHelper, ca.apiKeyHelperCommand(dir), 'settings carries the pointer command');
  assert.deepEqual(obj.hooks, { SessionStart: [] }, 'existing settings (the reporting hooks) are preserved, never clobbered');
  // The apiKeyHelper command, when run, must emit exactly the key on stdout.
  const out = require('node:child_process').execSync(obj.apiKeyHelper, { encoding: 'utf8' });
  assert.equal(out, 'sk-ant-topsecret-should-never-appear', 'apiKeyHelper resolves to exactly the stored key');
});

test('checkLive: absent key file is a positive NONE; a present key is verified live', async () => {
  const dir = freshDir('check1');
  let live = await ca.checkLive(dir);
  assert.equal(live.state, ca.STATE.NONE, 'no key stored -> positively NONE (nobody configured a key here)');

  ca.storeKey(dir, 'sk-ant-live');
  ca.setFetcher(async () => ({ status: 200, body: {} }));
  live = await ca.checkLive(dir);
  assert.equal(live.state, ca.STATE.CONNECTED, 'a stored key that Anthropic accepts is CONNECTED');
  assert.equal(live.checkedLive, true);
});

test('forget takes back BOTH the key file and the apiKeyHelper entry, leaving other settings', () => {
  const dir = freshDir('forget1');
  const settings = nodePath.join(dir, 'settings.json');
  fs.writeFileSync(settings, JSON.stringify({ theme: 'dark' }, null, 2));
  ca.storeKey(dir, 'sk-ant-todelete');
  ca.wireApiKeyHelper(settings, dir);
  assert.equal(fs.readFileSync(ca.keyFile(dir), 'utf8'), 'sk-ant-todelete');

  assert.equal(ca.forgetKey(dir), true);
  assert.equal(fs.existsSync(ca.keyFile(dir)), false, 'the key file is gone');
  const un = ca.unwireApiKeyHelper(settings);
  assert.equal(un.unwired, true);
  const obj = JSON.parse(fs.readFileSync(settings, 'utf8'));
  assert.equal('apiKeyHelper' in obj, false, 'the pointer is removed');
  assert.equal(obj.theme, 'dark', 'unrelated settings survive the untwire');
});

test('forgetKey also removes a leftover .tmp so a failed storeKey cannot strand a plaintext key', () => {
  const dir = freshDir('tmpclean1');
  // Simulate an interrupted storeKey: the temp with the raw key survives, the final file may too.
  fs.writeFileSync(ca.keyFile(dir), 'sk-ant-final', { mode: 0o600 });
  fs.writeFileSync(ca.keyFile(dir) + '.tmp', 'sk-ant-stranded-plaintext', { mode: 0o600 });
  ca.forgetKey(dir);
  assert.equal(fs.existsSync(ca.keyFile(dir)), false, 'the key file is gone');
  assert.equal(fs.existsSync(ca.keyFile(dir) + '.tmp'), false, 'the orphaned temp holding the raw key is also gone');
});
