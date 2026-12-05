'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9977 / #10086: engine/signindates.js (and its tools/signin-dates.js wrapper) reads every Claude account's sign-in end date, dates only. */
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { spawnSync } = require('child_process');
const le = require('./engine/loginexpiry');
const sd = require('./engine/signindates');

const NOW = Date.UTC(2026, 11, 5, 15, 0, 0);
const H = 3600000;
const cred = (refreshAt) => JSON.stringify({ claudeAiOauth: { accessToken: 'sk-ant-oat-SECRET', refreshToken: 'sk-ant-ort-SECRET', expiresAt: NOW + H, refreshTokenExpiresAt: refreshAt } });

/* A keychain keyed by service name, as loginexpiry's readCred sees it. */
function fakeKeychain(byDir) {
  const map = new Map();
  for (const [dir, body] of Object.entries(byDir)) map.set(le.serviceNameFor(dir === 'DEFAULT' ? undefined : dir), body);
  const asked = [];
  return { asked, readCred: (service) => { asked.push(service); return map.has(service) ? map.get(service) : null; } };
}

test('the default row reads the BARE entry and any other row its folder entry (#2129), API-key rows skipped', () => {
  const rows = sd.rowsToRead([
    { dir: '/h/.claude', isDefault: true, label: null },
    { dir: '/h/.claude-account-b', isDefault: false, label: 'account-b' },
    { dir: '/h/.claude-key', isDefault: false, label: 'key', apiKey: true },
  ]);
  assert.deepStrictEqual(rows.map((r) => r.account), ['default', 'account-b']);
  const kc = fakeKeychain({ DEFAULT: cred(NOW + 10 * 24 * H), '/h/.claude-account-b': cred(NOW + 2 * 24 * H) });
  const r = sd.readSigninDates({ rows, now: NOW, readCred: kc.readCred });
  assert.deepStrictEqual(kc.asked, [le.DEFAULT_SERVICE, le.serviceNameFor('/h/.claude-account-b')]);
  // Control for the arm above: the explicit default path is a DIFFERENT entry, so reading it would miss.
  assert.notStrictEqual(le.serviceNameFor('/h/.claude'), le.DEFAULT_SERVICE);
  // both rows, each with its own date (review 1: a swapped entry must show)
  assert.deepStrictEqual(r.accounts.map((a) => [a.account, a.state, a.daysLeft]), [['account-b', 'soon', 2], ['default', 'ok', 10]]);
});

test('the default sign-in is read even when AI Models does not list it; zero accounts is cannot-tell, never ok', () => {
  assert.deepStrictEqual(sd.rowsToRead([]).map((r) => [r.account, r.ccd]), [['default', undefined]]);
  assert.deepStrictEqual(sd.rowsToRead([{ dir: '/h/.claude-x', label: 'x' }]).map((r) => r.account), ['default', 'x']);
  const r = sd.readSigninDates({ rows: [], now: NOW, readCred: () => null });
  assert.deepStrictEqual([r.worst, sd.exitCodeFor(r.worst)], ['unreadable', 2]);
});

test('a folder name not in Kosmos shape is never echoed: it prints as account-<n>', () => {
  const rows = sd.rowsToRead([
    { dir: '/h/.claude', isDefault: true },
    { dir: '/h/.claude-jane.doe@corp.com', label: 'jane.doe@corp.com' },
    { dir: '/h/.claude-work1', label: 'work1' },
    { dir: '/h/.claude-x', label: 'default' },
  ]);
  assert.deepStrictEqual(rows.map((r) => r.account), ['default', 'account-2', 'work1', 'account-4']);
});

test('soon is under N x 24 hours: 47, 49 and 71 h soon, exactly 72 h ok, 73 h ok; exactly now is ended; N 0 turns soon off', () => {
  const hrs = [47, 49, 71, 72, 73, 0];
  const rows = hrs.map((h) => ({ account: 'h' + h, isDefault: false, ccd: '/h' + h }));
  const kc = fakeKeychain(Object.fromEntries(hrs.map((h) => ['/h' + h, cred(NOW + h * H)])));
  const r = sd.readSigninDates({ rows, now: NOW, readCred: kc.readCred, warnDays: 3 });
  assert.deepStrictEqual(r.accounts.map((a) => [a.account, a.state, a.daysLeft]),
    [['h0', 'ended', 0], ['h47', 'soon', 1], ['h49', 'soon', 2], ['h71', 'soon', 2], ['h72', 'ok', 3], ['h73', 'ok', 3]]);
  const off = sd.readSigninDates({ rows: rows.slice(0, 1), now: NOW, readCred: kc.readCred, warnDays: 0 });
  assert.strictEqual(off.accounts[0].state, 'ok');
  assert.strictEqual(r.worst, 'ended');
  assert.strictEqual(sd.exitCodeFor(r.worst), 3);
  const soonOnly = sd.readSigninDates({ rows: rows.slice(0, 5), now: NOW, readCred: kc.readCred, warnDays: 3 });
  assert.deepStrictEqual([soonOnly.worst, sd.exitCodeFor(soonOnly.worst)], ['soon', 3]);
});

test('ended, unreadable and ok: worst and exit codes, unreadable sorted last', () => {
  const rows = [{ account: 'gone', ccd: '/g' }, { account: 'none', ccd: '/n' }, { account: 'fine', ccd: '/f' }];
  const kc = fakeKeychain({ '/g': cred(NOW - H), '/f': cred(NOW + 30 * 24 * H) });
  const r = sd.readSigninDates({ rows, now: NOW, readCred: kc.readCred });
  assert.deepStrictEqual(r.accounts.map((a) => [a.account, a.state]), [['gone', 'ended'], ['fine', 'ok'], ['none', 'unreadable']]);
  assert.strictEqual(r.worst, 'ended');
  assert.strictEqual(sd.exitCodeFor('ended'), 3);
  // cannot tell is its own exit, never a pass
  const only = sd.readSigninDates({ rows: [rows[1], rows[2]], now: NOW, readCred: kc.readCred });
  assert.strictEqual(only.worst, 'unreadable');
  assert.strictEqual(sd.exitCodeFor(only.worst), 2);
  assert.strictEqual(sd.exitCodeFor('ok'), 0);
});

test('no token leaves the tool: the report holds dates only', () => {
  const kc = fakeKeychain({ '/a': cred(NOW + 5 * 24 * H) });
  const r = sd.readSigninDates({ rows: [{ account: 'a', ccd: '/a' }], now: NOW, readCred: kc.readCred });
  const out = JSON.stringify(r) + sd.textOf(r);
  assert.ok(!/SECRET|sk-ant/.test(out), out);
  // control: the fake credential really carried the secret, so the check above can fail
  assert.ok(/SECRET/.test(kc.readCred(le.serviceNameFor('/a'))));
});

test('readMs measures each read, so a slow keychain (a dialog) shows as a number', () => {
  let t = 0;
  const clock = () => t;
  const slow = (service) => { t += 5000; return null; };
  const r = sd.readSigninDates({ rows: [{ account: 'a', ccd: '/a' }], now: NOW, readCred: slow, clock });
  assert.strictEqual(r.accounts[0].readMs, 5000);
  assert.strictEqual(r.accounts[0].state, 'unreadable');
});

test('text output names the account, the date and SIGN IN AGAIN only when soon', () => {
  const kc = fakeKeychain({ '/a': cred(NOW + 30 * H), '/b': cred(NOW + 30 * 24 * H) });
  const t = sd.textOf(sd.readSigninDates({ rows: [{ account: 'a', ccd: '/a' }, { account: 'b', ccd: '/b' }], now: NOW, readCred: kc.readCred }));
  assert.match(t, /^a: ends 2026-12-06T21:00:00\.000Z \(1 day left\), SIGN IN AGAIN$/m);
  assert.match(t, /^b: ends .* \(30 days left\)$/m);
  assert.strictEqual(sd.textOf({ accounts: [] }), 'no Claude sign-in accounts found on this machine');
});

test('arguments: --warn-days takes a whole number; anything unknown is refused with exit 64', () => {
  assert.deepStrictEqual(sd.parseArgs(['--json', '--warn-days', '4']), { json: true, warnDays: 4 });
  for (const bad of ['x', '', ' 3', '0x10', '1e1', '61', '-1']) assert.throws(() => sd.parseArgs(['--warn-days', bad]), new RegExp('0 to 60'), JSON.stringify(bad));
  assert.throws(() => sd.parseArgs(['--warn-days']));
  assert.deepStrictEqual(sd.parseArgs(['--warn-days', '0']).warnDays, 0);
  assert.throws(() => sd.parseArgs(['--nope']));
  for (const entry of [['tools', 'signin-dates.js'], ['engine', 'signindates.js']]) {   // both: the installed app has no tools/
    const run = spawnSync(process.execPath, [path.join(__dirname, ...entry), '--nope'], { encoding: 'utf8' });
    assert.strictEqual(run.status, 64, entry.join('/'));
    assert.match(run.stderr, /unknown argument/);
  }
});

test('main: prints the report and returns the exit code; the accounts list and output are seams', () => {
  const said = [];
  const code = sd.main(['--json', '--warn-days', '0'], { out: (t) => said.push(t), err: () => {}, list: () => [], readCred: () => null });
  assert.strictEqual(code, 2);   // the default sign-in is still read; none here, so cannot tell
  const r = JSON.parse(said[0]);
  assert.deepStrictEqual([r.schema, r.warnDays, r.worst, r.accounts.length, r.accounts[0].account], [1, 0, 'unreadable', 1, 'default']);
  const errs = [];
  assert.strictEqual(sd.main(['--bad'], { out: () => {}, err: (t) => errs.push(t), list: () => [], readCred: () => null }), 64);
  assert.match(errs[0], /unknown argument: --bad/);
});

test('main with accounts: the schema-1 key set is pinned, and exit and text follow the worst state', () => {
  const said = [];
  const list = () => [{ dir: '/h/.claude', isDefault: true }, { dir: '/h/.claude-b', label: 'b' }];
  const kc = fakeKeychain({ DEFAULT: cred(NOW + 30 * 24 * H), '/h/.claude-b': cred(Date.now() + 24 * H) });
  const code = sd.main(['--json'], { out: (t) => said.push(t), err: () => {}, list, readCred: kc.readCred });
  const r = JSON.parse(said[0]);
  assert.deepStrictEqual(Object.keys(r), ['schema', 'readAt', 'warnDays', 'worst', 'accounts']);
  assert.strictEqual(r.accounts.length, 2);
  for (const a of r.accounts) assert.deepStrictEqual(Object.keys(a), ['account', 'isDefault', 'endsAt', 'daysLeft', 'state', 'readMs']);
  assert.deepStrictEqual([r.worst, code], ['soon', 3]);
  assert.deepStrictEqual(kc.asked.length, 2);   // both read, through the seam only
});

test('a failure inside the read is exit 2 with one line, and no message text (it can hold a path)', () => {
  const errs = [];
  const code = sd.main([], { out: () => {}, err: (t) => errs.push(t), readCred: () => null, list: () => { const e = new Error('/Users/someone/secret path'); e.code = 'EACCES'; throw e; } });
  assert.strictEqual(code, 2);
  assert.deepStrictEqual(errs, ['signin-dates: could not read the accounts (EACCES)']);
});

test('privacy (Splinter 12-05): nothing in the product requires engine/signindates; only its tools/ wrapper and tests do', () => {
  const fs = require('fs');
  const root = __dirname;
  const skip = new Set(['node_modules', '.git', 'dist', 'build', 'Kosmos', 'ios', 'android']);
  const found = [];
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) { if (!skip.has(e.name) && !e.name.startsWith('.')) walk(path.join(dir, e.name), rel ? rel + '/' + e.name : e.name); continue; }
      if (!/\.(c|m)?js$/.test(e.name) || /\.test\.(c|m)?js$/.test(e.name)) continue;
      const file = rel ? rel + '/' + e.name : e.name;
      if (file === 'engine/signindates.js') continue;
      if (/signindates/.test(fs.readFileSync(path.join(dir, e.name), 'utf8'))) found.push(file);
    }
  };
  walk(root, '');
  assert.deepStrictEqual(found, ['tools/signin-dates.js']);
});
