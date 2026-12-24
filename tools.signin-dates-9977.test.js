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
  ], { realHome: '/h' });
  assert.deepStrictEqual(rows.map((r) => r.account), ['default', 'account-b']);
  const kc = fakeKeychain({ DEFAULT: cred(NOW + 10 * 24 * H), '/h/.claude-account-b': cred(NOW + 2 * 24 * H) });
  const r = sd.readSigninDates({ rows, now: NOW, readCred: kc.readCred });
  assert.deepStrictEqual(kc.asked, [le.DEFAULT_SERVICE, le.serviceNameFor('/h/.claude-account-b')]);
  // Control for the arm above: the explicit default path is a DIFFERENT entry, so reading it would miss.
  assert.notStrictEqual(le.serviceNameFor('/h/.claude'), le.DEFAULT_SERVICE);
  // both rows, each with its own date (review 1: a swapped entry must show)
  assert.deepStrictEqual(r.accounts.map((a) => [a.account, a.state, a.daysLeft]), [['account-b', 'soon', 2], ['default', 'ok', 10]]);
});

test('the default sign-in is read even when AI Models does not list it; dropped only when unlisted AND unreadable', () => {
  assert.deepStrictEqual(sd.rowsToRead([], { realHome: '/h' }).map((r) => [r.account, r.ccd, r.dropIfUnreadable]), [['default', undefined, true]]);
  assert.deepStrictEqual(sd.rowsToRead([{ dir: '/h/.claude-x', label: 'x' }], { realHome: '/h' }).map((r) => r.account), ['default', 'x']);
  // unlisted and unreadable: no default sign-in on this machine, so no row (review 2: not cannot-tell forever)
  const kc = fakeKeychain({ '/h/.claude-x': cred(NOW + 30 * 24 * H) });
  const none = sd.readSigninDates({ rows: sd.rowsToRead([{ dir: '/h/.claude-x', label: 'x' }], { realHome: '/h' }), now: NOW, readCred: kc.readCred, entryExists: () => false });
  assert.deepStrictEqual([none.accounts.map((a) => a.account), none.worst], [['x'], 'ok']);
  // unlisted but readable (the 12-05 case: an ended default with no account record): read and told
  const kc2 = fakeKeychain({ DEFAULT: cred(NOW - H) });
  assert.strictEqual(sd.readSigninDates({ rows: sd.rowsToRead([], { realHome: '/h' }), now: NOW, readCred: kc2.readCred }).worst, 'ended');
  // listed and unreadable: kept, cannot tell
  const listed = sd.readSigninDates({ rows: sd.rowsToRead([{ dir: '/h/.claude', isDefault: true }], { realHome: '/h' }), now: NOW, readCred: () => null });
  assert.deepStrictEqual([listed.accounts.map((a) => [a.account, a.state]), listed.worst], [[['default', 'unreadable']], 'unreadable']);
  // nothing at all: cannot tell, never ok
  const r = sd.readSigninDates({ rows: [], now: NOW, readCred: () => null });
  assert.deepStrictEqual([r.worst, sd.exitCodeFor(r.worst)], ['unreadable', 2]);
});

test('review 2, the #3417 pin: a global CLAUDE_CONFIG_DIR makes the default read that folder entry, and its row is not read twice', () => {
  const list = [{ dir: '/h/.claude', isDefault: true }, { dir: '/h/.claude-work1', label: 'work1' }, { dir: '/h/.claude-b', label: 'b' }];
  const rows = sd.rowsToRead(list, { pinned: '/h/.claude-work1', realHome: '/h' });
  assert.deepStrictEqual(rows.map((r) => [r.account, r.ccd]), [['default', '/h/.claude-work1'], ['b', '/h/.claude-b']]);
  const kc = fakeKeychain({ DEFAULT: cred(NOW + 30 * 24 * H), '/h/.claude-work1': cred(NOW + 24 * H), '/h/.claude-b': cred(NOW + 30 * 24 * H) });
  const r = sd.readSigninDates({ rows, now: NOW, readCred: kc.readCred });
  assert.deepStrictEqual(kc.asked, [le.serviceNameFor('/h/.claude-work1'), le.serviceNameFor('/h/.claude-b')]);
  assert.strictEqual(r.accounts.find((a) => a.account === 'default').state, 'soon');   // the pinned date, not the bare one
  // no pin ('' none, null tmux could not be asked): the bare entry, as create.claudeProbeDir reads it
  for (const pinned of ['', null]) assert.strictEqual(sd.rowsToRead(list, { pinned, realHome: '/h' })[0].ccd, undefined);
});

test('names: AI Models labels as they are; a folder name not in that shape prints as row.<n>, which no label can equal', () => {
  const rows = sd.rowsToRead([
    { dir: '/h/.claude', isDefault: true },
    { dir: '/h/.claude-jane.doe@corp.com', label: 'jane.doe@corp.com' },
    { dir: '/h/.claude-work1', label: 'work1' },
    { dir: '/h/.claude-x', label: 'default' },
    { dir: '/h/.claude-row-2', label: 'row-2' },
  ], { realHome: '/h' });
  assert.deepStrictEqual(rows.map((r) => r.account), ['default', 'row.2', 'work1', 'row.4', 'row-2']);
});

test('review 2: an end date out of range (1e300) is that row unreadable, never a throw that hides the rest', () => {
  const kc = fakeKeychain({ '/a': cred(1e300), '/b': cred(NOW + 30 * 24 * H) });
  const r = sd.readSigninDates({ rows: [{ account: 'a', ccd: '/a' }, { account: 'b', ccd: '/b' }], now: NOW, readCred: kc.readCred });
  assert.deepStrictEqual(r.accounts.map((a) => [a.account, a.state]), [['b', 'ok'], ['a', 'unreadable']]);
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

test('kosmos#11832: the text gives the local time first and keeps the UTC instant; the JSON keeps the instant only', () => {
  const kc = fakeKeychain({ '/a': cred(NOW + 30 * H), '/b': cred(NOW - H) });
  const r = sd.readSigninDates({ rows: [{ account: 'a', ccd: '/a' }, { account: 'b', ccd: '/b' }], now: NOW, readCred: kc.readCred });
  const iso = r.accounts.find((a) => a.account === 'a').endsAt;
  assert.match(iso, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/, 'endsAt in the report is still the ISO instant (schema 1)');
  const chi = sd.textOf(r, { timeZone: 'America/Chicago' });
  assert.match(chi, /^b: ENDED \d{4}-\d\d-\d\d \d\d:\d\d CST \(\d{4}-[^)]+Z\)$/m, chi);
  // Control: another zone gives another clock time for the same instant, so the local part is really the zone's.
  const utc = sd.textOf(r, { timeZone: 'UTC' });
  assert.notStrictEqual(chi, utc);
  assert.match(utc, new RegExp('^a: ends ' + iso.slice(0, 10) + ' ' + iso.slice(11, 16) + ' UTC \\(' + iso.replace(/\./g, '\\.') + '\\)', 'm'), utc);
  // An unknown zone name falls back to the instant alone, as before #11832.
  assert.match(sd.textOf(r, { timeZone: 'Not/AZone' }), new RegExp('^a: ends ' + iso.replace(/\./g, '\\.') + ' \\(1 day left\\)', 'm'));
});

test('text output names the account, the date and SIGN IN AGAIN only when soon', () => {
  const kc = fakeKeychain({ '/a': cred(NOW + 30 * H), '/b': cred(NOW + 30 * 24 * H) });
  const t = sd.textOf(sd.readSigninDates({ rows: [{ account: 'a', ccd: '/a' }, { account: 'b', ccd: '/b' }], now: NOW, readCred: kc.readCred }), { timeZone: 'America/Chicago' });
  assert.match(t, /^a: ends 2026-12-06 15:00 CST \(2026-12-06T21:00:00\.000Z\) \(1 day left\), SIGN IN AGAIN$/m);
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
  const code = sd.main(['--json', '--warn-days', '0'], { out: (t) => said.push(t), err: () => {}, list: () => [], pinned: () => '', readCred: () => null, entryExists: () => false });
  assert.strictEqual(code, 2);   // no default sign-in and nothing listed: no accounts, so cannot tell
  const r = JSON.parse(said[0]);
  assert.deepStrictEqual([r.schema, r.warnDays, r.worst, r.accounts.length], [1, 0, 'unreadable', 0]);
  const errs = [];
  assert.strictEqual(sd.main(['--bad'], { out: () => {}, err: (t) => errs.push(t), list: () => [], pinned: () => '', readCred: () => null }), 64);
  assert.match(errs[0], /unknown argument: --bad/);
  assert.match(errs[1], /^usage: signindates\.js /);
});

test('main with accounts: the schema-1 key set is pinned, and exit and text follow the worst state', () => {
  const said = [];
  const list = () => [{ dir: '/h/.claude', isDefault: true }, { dir: '/h/.claude-b', label: 'b' }];
  const kc = fakeKeychain({ DEFAULT: cred(NOW + 30 * 24 * H), '/h/.claude-b': cred(NOW + 24 * H) });
  const code = sd.main(['--json'], { out: (t) => said.push(t), err: () => {}, list, pinned: () => '', readCred: kc.readCred, now: NOW, realHome: '/h' });
  const r = JSON.parse(said[0]);
  assert.deepStrictEqual(Object.keys(r), ['schema', 'readAt', 'warnDays', 'worst', 'accounts']);
  assert.strictEqual(r.accounts.length, 2);
  for (const a of r.accounts) assert.deepStrictEqual(Object.keys(a), ['account', 'isDefault', 'endsAt', 'daysLeft', 'state', 'readMs']);
  assert.deepStrictEqual([r.worst, code], ['soon', 3]);
  assert.deepStrictEqual(kc.asked.length, 2);   // both read, through the seam only
});

test('a failure inside the read is exit 2 with one line, and no message text (it can hold a path)', () => {
  const errs = [];
  const code = sd.main([], { out: () => {}, err: (t) => errs.push(t), pinned: () => '', readCred: () => null, list: () => { const e = new Error('/Users/someone/secret path'); e.code = 'EACCES'; throw e; } });
  assert.strictEqual(code, 2);
  assert.deepStrictEqual(errs, ['signin-dates: could not read the accounts (EACCES)']);
});

/* Privacy (Splinter 12-05): the reader runs only when a person or our own job calls it, so nothing else may mention it.
 * Review 2: every file of every type in the repository is read (the extensionless `kosmos` command, shell, HTML, the
 * Windows and Linux builders' inputs), for either spelling, so a require, a spawn by path or a CLI verb all show.
 * Only the reader, its tools/ wrapper, tests and the .claude/plans/ notes may name it (review 7: not hooks, skills or
 * settings under .claude/, which can run commands). Not covered: a name built at run
 * time from pieces ('signin' + 'dates'); a reviewer reads for that.
 * kosmos#10086 item 3 (Splinter, 12-07 21:37): tools/release.sh, and only it, by its exact name. A release cut is "our
 * own job" in the ruling's words: its step 1h prints the dates on the cut machine, and only in a real cut (never under
 * CI, a node --test run or a sandbox HOME), to the cut's own terminal and log. A literal, never a pattern, so no other
 * tools/ file gains it by its name. */
const MAY_NAME_IT = (f) => f === 'engine/signindates.js' || f === 'tools/signin-dates.js' || f === 'tools/release.sh' || /\.test\.[cm]?js$/.test(f) || f.startsWith('.claude/plans/')
  // kosmos#11360: the Windows time table lists every Windows test file by name with its seconds, this file's own name among
  // them, and holds nothing else.
  || f === 'tools/windows-test-times.json';
function filesNaming(root, pattern) {
  const fs = require('fs');
  const found = [];
  (function walk(dir, rel) {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }   // review 7: another test's temp dir, gone mid-walk
    for (const e of entries) {
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.name === 'node_modules' || e.name === '.git' || (!rel && e.name === 'dist') || e.isSymbolicLink()) continue;   // dist: a local bundle build (review 8)   // .git: a worktree's is a file naming its branch
      if (e.isDirectory()) { walk(path.join(dir, e.name), r); continue; }
      if (!e.isFile()) continue;
      let buf;
      try {   // review 3: a file that vanished or cannot be read is skipped, never a red
        if (fs.statSync(path.join(dir, e.name)).size > 5e6) continue;
        buf = fs.readFileSync(path.join(dir, e.name));
      } catch { continue; }
      if (buf.subarray(0, 8000).includes(0)) continue;   // a binary file
      if (pattern.test(buf.toString('utf8'))) found.push(r);
    }
  })(root, '');
  return found;
}

test('privacy (Splinter 12-05): no file in the repository but the reader, its wrapper, tests and plan notes names it (and tools/release.sh, for the cut step 1h)', () => {
  const others = filesNaming(__dirname, /signin-?dates/i).filter((f) => !MAY_NAME_IT(f));
  assert.deepStrictEqual(others, []);
  // control: the same walk finds the files that do name it, so an empty list above is a search that ran
  const all = filesNaming(path.join(__dirname, 'tools'), /signin-?dates/i);
  assert.ok(all.includes('signin-dates.js'), JSON.stringify(all));
});

test('pinnedDefault asks tmux quietly: a pin is read, none is empty, and tmux\'s own words never reach stderr',
  { skip: process.platform === 'win32' && 'its tmux stand-ins are sh scripts; Windows has no tmux pin to read' }, () => {
  const fs = require('fs');
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-tmux-'));
  const stub = (name, body) => { const f = path.join(dir, name); fs.writeFileSync(f, '#!/bin/sh\n' + body + '\n'); fs.chmodSync(f, 0o755); return f; };
  const pinnedBin = stub('pinned', 'echo "CLAUDE_CONFIG_DIR=/h/.claude-work1"');
  const noneBin = stub('none', 'echo "unknown variable: CLAUDE_CONFIG_DIR" >&2; exit 1');
  const was = process.env.AGENT_WORKFORCE_TMUX_BIN;
  try {
    process.env.AGENT_WORKFORCE_TMUX_BIN = pinnedBin;
    assert.strictEqual(sd.pinnedDefault(), '/h/.claude-work1');
    process.env.AGENT_WORKFORCE_TMUX_BIN = noneBin;
    assert.strictEqual(sd.pinnedDefault(), '');
    // the stderr line: run the same ask in a child and read what it printed
    const r = spawnSync(process.execPath, ['-e', "require(" + JSON.stringify(path.join(__dirname, 'engine', 'signindates.js')) + ").pinnedDefault()"],
      { encoding: 'utf8', env: (({ NODE_OPTIONS, ...rest }) => ({ ...rest, AGENT_WORKFORCE_TMUX_BIN: noneBin }))(process.env) });   // review 7: no NODE_OPTIONS warnings on stderr
    assert.strictEqual(r.stderr, '');
    // control: the stub really does print it, so an empty stderr above is the reader keeping it out
    assert.match(spawnSync(noneBin, [], { encoding: 'utf8' }).stderr, /unknown variable/);
  } finally {
    if (was === undefined) delete process.env.AGENT_WORKFORCE_TMUX_BIN; else process.env.AGENT_WORKFORCE_TMUX_BIN = was;
  }
});

test('review 3: a default row that is not the real ~/.claude (a sandbox) is read by its own folder, as claudeProbeDir does', () => {
  const list = [{ dir: '/sandbox/.claude', isDefault: true }];
  assert.deepStrictEqual(sd.rowsToRead(list, { pinned: '/h/.claude-work1', realHome: '/h' })[0].ccd, '/sandbox/.claude');
  // control: the same list with the real home there reads the pin
  assert.deepStrictEqual(sd.rowsToRead(list, { pinned: '/h/.claude-work1', realHome: '/sandbox' })[0].ccd, '/h/.claude-work1');
});

test('review 3: main hands the pin to the rows (the default reads the pinned entry through main too)', () => {
  const kc = fakeKeychain({ '/h/.claude-work1': cred(NOW + 30 * 24 * H) });
  const said = [];
  const code = sd.main(['--json'], { out: (t) => said.push(t), err: () => {}, list: () => [{ dir: '/h/.claude', isDefault: true }],
    pinned: () => '/h/.claude-work1', readCred: kc.readCred, now: NOW, realHome: '/h' });
  assert.deepStrictEqual(kc.asked, [le.serviceNameFor('/h/.claude-work1')]);
  assert.deepStrictEqual([code, JSON.parse(said[0]).accounts[0].state], [0, 'ok']);
});

test('review 3: pinnedDefault asks each tmux in turn until one can talk to the server; none is null', () => {
  const fail = (status, stderr) => { const e = new Error('tmux'); e.status = status; e.stderr = stderr; throw e; };
  const calls = [];
  const exists = (f) => f === '/nonexistent-sd9977/a/tmux' || f === '/nonexistent-sd9977/b/tmux';
  const ask = (answers) => sd.pinnedDefault({ exists, exec: (bin, args, opts) => { calls.push([bin, 'TMUX' in opts.env]); return answers[bin](); } });
  const wasTmux = process.env.TMUX;
  const wasKnown = process.env.KOSMOS_TMUX_KNOWN;
  process.env.TMUX = '/tmp/tmux-501/default,1,0';   // review 4: so "TMUX is never passed on" can fail off a pane too
  // review 8: paths that exist nowhere, so realpath and the machine's own tmux files cannot change the answer
  process.env.KOSMOS_TMUX_KNOWN = '/nonexistent-sd9977/a/tmux /nonexistent-sd9977/b/tmux';
  const wasBin = process.env.AGENT_WORKFORCE_TMUX_BIN;
  delete process.env.AGENT_WORKFORCE_TMUX_BIN;
  try {
  // the first tmux is another version: it is skipped, the second answers with the pin
  assert.strictEqual(ask({ '/nonexistent-sd9977/a/tmux': () => fail(1, 'protocol version mismatch (client 9, server 8)'),
    '/nonexistent-sd9977/b/tmux': () => 'CLAUDE_CONFIG_DIR=/h/.claude-work1\n' }), '/h/.claude-work1');
  assert.deepStrictEqual(calls.map((c) => c[0]), ['/nonexistent-sd9977/a/tmux', '/nonexistent-sd9977/b/tmux']);
  assert.ok(calls.every((c) => c[1] === false), 'TMUX is never passed on');
  // tmux's own "nothing pinned" ends the search
  calls.length = 0;
  assert.strictEqual(ask({ '/nonexistent-sd9977/a/tmux': () => fail(1, 'unknown variable: CLAUDE_CONFIG_DIR') }), '');
  assert.strictEqual(calls.length, 1);
  // nobody can ask (not executable, timed out, and PATH's tmux missing): cannot tell
  assert.strictEqual(ask({ '/nonexistent-sd9977/a/tmux': () => fail(126, ''), '/nonexistent-sd9977/b/tmux': () => fail(null, ''), tmux: () => fail(null, '') }), null);
  // tmux's other "nothing to read" answers end the search as none too
  for (const said of ['no server running on /tmp/tmux-501/default', 'error connecting to /tmp/tmux-501/default (No such file or directory)']) {
    calls.length = 0;
    assert.strictEqual(ask({ '/nonexistent-sd9977/a/tmux': () => fail(1, said) }), '', said);
    assert.strictEqual(calls.length, 1, said);
  }
  // KOSMOS_TMUX_KNOWN replaces the known places, as the supervisor's ${KOSMOS_TMUX_KNOWN-...}
  process.env.KOSMOS_TMUX_KNOWN = '/nonexistent-sd9977/b/tmux';
  calls.length = 0;
  assert.strictEqual(ask({ '/nonexistent-sd9977/b/tmux': () => 'CLAUDE_CONFIG_DIR=/h/.claude-b\n' }), '/h/.claude-b');
  assert.deepStrictEqual(calls.map((c) => c[0]), ['/nonexistent-sd9977/b/tmux']);
  } finally {
    if (wasTmux === undefined) delete process.env.TMUX; else process.env.TMUX = wasTmux;
    if (wasKnown === undefined) delete process.env.KOSMOS_TMUX_KNOWN; else process.env.KOSMOS_TMUX_KNOWN = wasKnown;
    if (wasBin === undefined) delete process.env.AGENT_WORKFORCE_TMUX_BIN; else process.env.AGENT_WORKFORCE_TMUX_BIN = wasBin;
  }
});

test('review 4: a pin naming a LISTED account whose entry cannot be read keeps that row as unreadable, never a false ok', () => {
  const list = [{ dir: '/h/.claude-work1', label: 'work1' }, { dir: '/h/.claude-b', label: 'b' }];   // the default unlisted (12-05)
  const rows = sd.rowsToRead(list, { pinned: '/h/.claude-work1', realHome: '/h' });
  const kc = fakeKeychain({ '/h/.claude-b': cred(NOW + 30 * 24 * H) });
  const r = sd.readSigninDates({ rows, now: NOW, readCred: kc.readCred });
  assert.deepStrictEqual([r.accounts.map((a) => [a.account, a.state]), r.worst, sd.exitCodeFor(r.worst)],
    [[['b', 'ok'], ['default', 'unreadable']], 'unreadable', 2]);
  // control: a pin naming an UNLISTED folder that cannot be read is still dropped (no such sign-in here)
  const r2 = sd.readSigninDates({ rows: sd.rowsToRead(list, { pinned: '/h/.claude-gone', realHome: '/h' }), now: NOW,
    readCred: fakeKeychain({ '/h/.claude-work1': cred(NOW + 30 * 24 * H), '/h/.claude-b': cred(NOW + 30 * 24 * H) }).readCred, entryExists: () => false });
  assert.deepStrictEqual(r2.accounts.map((a) => a.account), ['work1', 'b']);
});

test('review 4: the end-date limit is the last moment of 9999', () => {
  const at = Date.UTC(9999, 11, 31, 12);
  const r = sd.readSigninDates({ rows: [{ account: 'a', ccd: '/a' }], now: NOW, readCred: fakeKeychain({ '/a': cred(at) }).readCred });
  assert.strictEqual(r.accounts[0].state, 'ok');
  // review 5: and one millisecond past it is unreadable
  const past = sd.readSigninDates({ rows: [{ account: 'a', ccd: '/a' }], now: NOW, readCred: fakeKeychain({ '/a': cred(Date.UTC(10000, 0, 1)) }).readCred });
  assert.strictEqual(past.accounts[0].state, 'unreadable');
});

test('review 5: a pin that could not be asked (null) is cannot-tell, even when the bare entry is fine, and is never dropped', () => {
  const kc = fakeKeychain({ DEFAULT: cred(NOW + 30 * 24 * H) });
  for (const list of [[{ dir: '/h/.claude', isDefault: true }], []]) {
    const r = sd.readSigninDates({ rows: sd.rowsToRead(list, { pinned: null, realHome: '/h' }), now: NOW, readCred: kc.readCred });
    assert.deepStrictEqual([r.accounts.map((a) => [a.account, a.state]), sd.exitCodeFor(r.worst)], [[['default', 'unreadable']], 2]);
  }
  // control: a known "no pin" reads the bare entry and says ok
  const ok = sd.readSigninDates({ rows: sd.rowsToRead([], { pinned: '', realHome: '/h' }), now: NOW, readCred: kc.readCred });
  assert.deepStrictEqual(ok.accounts.map((a) => [a.account, a.state]), [['default', 'ok']]);
});

test('review 5: pinnedDefault: Permission denied is could-not-ask; no tmux anywhere is none; real-path duplicates asked once; empty KOSMOS_TMUX_KNOWN is none known', { skip: process.platform === 'win32' && 'symlinks need a privilege there; Windows has no tmux pin' }, () => {
  const fs = require('fs');
  const os = require('os');
  const fail = (status, stderr, code) => { const e = new Error('tmux'); e.status = status; e.stderr = stderr; e.code = code; throw e; };
  const was = { k: process.env.KOSMOS_TMUX_KNOWN, b: process.env.AGENT_WORKFORCE_TMUX_BIN };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-real-'));
  const realBin = path.join(dir, 'tmux-real');
  fs.writeFileSync(realBin, '');
  fs.symlinkSync(realBin, path.join(dir, 'tmux-link'));
  const onlyScratch = (f) => f.startsWith(dir + path.sep);   // review 6: never the machine's own tmux files
  try {
    delete process.env.AGENT_WORKFORCE_TMUX_BIN;
    process.env.KOSMOS_TMUX_KNOWN = realBin;
    assert.strictEqual(sd.pinnedDefault({ exists: onlyScratch, exec: (bin) => (bin === 'tmux' ? fail(null, '', 'ENOENT') : fail(1, 'error connecting to /tmp/tmux-501/default (Permission denied)')) }), null);
    process.env.KOSMOS_TMUX_KNOWN = '';
    const asked = [];
    assert.strictEqual(sd.pinnedDefault({ exists: onlyScratch, exec: (bin) => { asked.push(bin); return fail(null, '', 'ENOENT'); } }), '');
    assert.deepStrictEqual(asked, ['tmux']);   // empty: no known places, and the PATH tmux is not there at all
    process.env.KOSMOS_TMUX_KNOWN = realBin + ' ' + path.join(dir, 'tmux-link');
    asked.length = 0;
    sd.pinnedDefault({ exists: onlyScratch, exec: (bin) => { asked.push(bin); return fail(null, '', 'ETIMEDOUT'); } });
    assert.deepStrictEqual(asked, [realBin, 'tmux']);   // the link resolves to the same file: asked once
  } finally {
    for (const [k, v] of [['KOSMOS_TMUX_KNOWN', was.k], ['AGENT_WORKFORCE_TMUX_BIN', was.b]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('review 6: the text says why the default cannot be told when tmux could not be asked; the JSON keys stay schema 1', () => {
  const r = sd.readSigninDates({ rows: sd.rowsToRead([], { pinned: null, realHome: '/h' }), now: NOW, readCred: () => null });
  assert.strictEqual(sd.textOf(r), 'default: could not be read (tmux could not be asked which sign-in agents use)');
  assert.deepStrictEqual(Object.keys(JSON.parse(JSON.stringify(r)).accounts[0]), ['account', 'isDefault', 'endsAt', 'daysLeft', 'state', 'readMs']);
});

test('review 6: the real-home check holds with a drive letter (Windows path.resolve adds one; join does not)', () => {
  const realHome = path.resolve('/h');
  const rows = sd.rowsToRead([{ dir: path.resolve('/h/.claude'), isDefault: true }], { pinned: '/h/.claude-work1', realHome });
  assert.strictEqual(rows[0].ccd, '/h/.claude-work1');
  assert.strictEqual(sd.rowsToRead([{ dir: '/h/.claude', isDefault: true }], { pinned: '', realHome: '/h' })[0].ccd, undefined);
});

test('review 7: an unlisted default whose read FAILED (a dialog timed out, a denied read) is cannot-tell, never dropped into a false ok', () => {
  const list = [{ dir: '/h/.claude-work1', label: 'work1' }];   // the 12-05 shape: the default is not listed
  const kc = fakeKeychain({ '/h/.claude-work1': cred(NOW + 30 * 24 * H) });   // the default's read returns nothing
  const asked = [];
  const run = (answer) => sd.readSigninDates({ rows: sd.rowsToRead(list, { realHome: '/h' }), now: NOW, readCred: kc.readCred,
    entryExists: (ccd) => { asked.push(ccd); return answer; } });
  for (const answer of [true, null]) {   // the entry is there but unreadable, or its existence cannot be told
    const r = run(answer);
    assert.deepStrictEqual([r.accounts.map((a) => [a.account, a.state]), sd.exitCodeFor(r.worst)], [[['work1', 'ok'], ['default', 'unreadable']], 2], String(answer));
  }
  const gone = run(false);   // proven absent: no default sign-in on this machine
  assert.deepStrictEqual([gone.accounts.map((a) => a.account), sd.exitCodeFor(gone.worst)], [['work1'], 0]);
  assert.deepStrictEqual(asked, [undefined, undefined, undefined]);   // asked about the bare entry, the one the default reads
  // a caller with a stand-in readCred and no entryExists can never prove absence: the row is kept
  const kept = sd.readSigninDates({ rows: sd.rowsToRead(list, { realHome: '/h' }), now: NOW, readCred: kc.readCred });
  assert.strictEqual(kept.accounts.length, 2);
});

test('review 7: entryExistsDefault off macOS: a missing credentials file is absent, a present one exists', () => {
  const fs = require('fs');
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-exists-'));
  const ccd = path.join(dir, '.claude-work1');
  const opts = { platform: 'linux', home: dir, userHome: dir };   // loginexpiry reads no folder outside the given home
  try {
    fs.mkdirSync(ccd);
    assert.strictEqual(sd.entryExistsDefault(ccd, opts), false);
    fs.writeFileSync(path.join(ccd, '.credentials.json'), '{}');
    assert.strictEqual(sd.entryExistsDefault(ccd, opts), true);
    // control: a folder outside that home is never looked at, so its existence cannot be told
    assert.strictEqual(sd.entryExistsDefault(ccd, { platform: 'linux', home: path.join(dir, 'elsewhere'), userHome: path.join(dir, 'elsewhere') }), null);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('review 8: loginexpiry.credExists through its exec seam: exit 0 exists, 44 absent, anything else cannot tell; attributes only', () => {
  const fail = (status, signal, code) => { const e = new Error('security'); e.status = status; e.signal = signal; e.code = code; throw e; };
  const asked = [];
  const ask = (doit) => le.credExists('Claude Code-credentials', undefined, { platform: 'darwin', exec: (cmd, args, opts) => { asked.push([cmd, args, opts.timeout]); return doit(); } });
  const was = process.env.KOSMOS_BC_LOGIN_UNTIL_MS;
  delete process.env.KOSMOS_BC_LOGIN_UNTIL_MS;
  try {
    assert.strictEqual(ask(() => ''), true);
    assert.strictEqual(ask(() => fail(44)), false);
    for (const [status, signal, code] of [[36, null, undefined], [51, null, undefined], [null, 'SIGTERM', 'ETIMEDOUT'], [null, null, 'ENOENT']]) {
      assert.strictEqual(ask(() => fail(status, signal, code)), null, String(status || code));
    }
    assert.deepStrictEqual(asked[0], ['security', ['find-generic-password', '-s', 'Claude Code-credentials'], 5000]);   // never -w
    assert.ok(asked.every((a) => !a[1].includes('-w')));
  } finally {
    if (was === undefined) delete process.env.KOSMOS_BC_LOGIN_UNTIL_MS; else process.env.KOSMOS_BC_LOGIN_UNTIL_MS = was;
  }
});

test('review 8: a stale tmux socket (Connection refused) is no server, so no pin', () => {
  const e = new Error('tmux'); e.status = 1; e.stderr = 'error connecting to /tmp/tmux-501/default (Connection refused)';
  const was = process.env.KOSMOS_TMUX_KNOWN;
  process.env.KOSMOS_TMUX_KNOWN = '/nonexistent-sd9977/a/tmux';
  try {
    assert.strictEqual(sd.pinnedDefault({ exists: (f) => f === '/nonexistent-sd9977/a/tmux', exec: () => { throw e; } }), '');
  } finally { if (was === undefined) delete process.env.KOSMOS_TMUX_KNOWN; else process.env.KOSMOS_TMUX_KNOWN = was; }
});

test('review 9: credExists on a sandboxed board never asks the keychain: the stand-in date is "exists", any refusal "cannot tell", never absent', () => {
  const fs = require('fs');
  const os = require('os');
  const was = { v: process.env.KOSMOS_BC_LOGIN_UNTIL_MS, h: process.env.AGENT_WORKFORCE_HOME };
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-sandbox-'));
  const exec = () => { throw new Error('the real keychain was asked'); };
  try {
    process.env.AGENT_WORKFORCE_HOME = sandbox;
    process.env.KOSMOS_BC_LOGIN_UNTIL_MS = String(NOW + 30 * 24 * H);
    assert.strictEqual(le.credExists(le.DEFAULT_SERVICE, undefined, { platform: 'darwin', exec }), true);
    assert.strictEqual(le.credExists(le.serviceNameFor('/h/.claude-b'), '/h/.claude-b', { platform: 'darwin', exec }), null);   // not the default
    process.env.KOSMOS_BC_LOGIN_UNTIL_MS = 'not-a-date';
    assert.strictEqual(le.credExists(le.DEFAULT_SERVICE, undefined, { platform: 'darwin', exec }), null);
  } finally {
    for (const [k, v] of [['KOSMOS_BC_LOGIN_UNTIL_MS', was.v], ['AGENT_WORKFORCE_HOME', was.h]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    fs.rmSync(sandbox, { recursive: true, force: true });
  }
});
