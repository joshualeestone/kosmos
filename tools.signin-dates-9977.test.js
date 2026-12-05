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
  const kc = fakeKeychain({ DEFAULT: cred(NOW + 10 * 24 * H), '/h/.claude-account-b': cred(NOW + 20 * 24 * H) });
  const r = sd.readSigninDates({ rows, now: NOW, readCred: kc.readCred });
  assert.deepStrictEqual(kc.asked, [le.DEFAULT_SERVICE, le.serviceNameFor('/h/.claude-account-b')]);
  // Control for the arm above: the explicit default path is a DIFFERENT entry, so reading it would miss.
  assert.notStrictEqual(le.serviceNameFor('/h/.claude'), le.DEFAULT_SERVICE);
  assert.strictEqual(r.accounts.find((a) => a.account === 'default').state, 'ok');
});

test('soon is under N x 24 hours, exact: 71 h is soon, 73 h is ok, and a daily run sees soon with 48 h+ left', () => {
  const rows = [{ account: 'a', isDefault: false, ccd: '/a' }, { account: 'b', isDefault: false, ccd: '/b' }];
  const kc = fakeKeychain({ '/a': cred(NOW + 71 * H), '/b': cred(NOW + 73 * H) });
  const r = sd.readSigninDates({ rows, now: NOW, readCred: kc.readCred, warnDays: 3 });
  assert.deepStrictEqual(r.accounts.map((a) => [a.account, a.state, a.daysLeft]), [['a', 'soon', 2], ['b', 'ok', 3]]);
  assert.strictEqual(r.worst, 'soon');
  assert.strictEqual(sd.exitCodeFor(r.worst), 3);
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
  assert.throws(() => sd.parseArgs(['--warn-days', 'x']));
  assert.throws(() => sd.parseArgs(['--nope']));
  for (const entry of [['tools', 'signin-dates.js'], ['engine', 'signindates.js']]) {   // both: the installed app has no tools/
    const run = spawnSync(process.execPath, [path.join(__dirname, ...entry), '--nope'], { encoding: 'utf8' });
    assert.strictEqual(run.status, 64, entry.join('/'));
    assert.match(run.stderr, /unknown argument/);
  }
});

test('main: prints the report and returns the exit code; the accounts list and output are seams', () => {
  const said = [];
  const code = sd.main(['--json', '--warn-days', '0'], { out: (t) => said.push(t), err: () => {}, list: () => [] });
  assert.strictEqual(code, 0);
  const r = JSON.parse(said[0]);
  assert.deepStrictEqual([r.schema, r.warnDays, r.worst, r.accounts.length], [1, 0, 'ok', 0]);
  const errs = [];
  assert.strictEqual(sd.main(['--bad'], { out: () => {}, err: (t) => errs.push(t), list: () => [] }), 64);
  assert.match(errs[0], /unknown argument: --bad/);
});
