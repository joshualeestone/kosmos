'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#12022: engine/acctconn.js reads the connectors in the person's Claude account from `claude mcp list`.
 *   node --test engine/acctconn-12022.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SB = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-acctconn-12022-'));
process.env.AGENT_WORKFORCE_DATA = SB;
const store = require('./store');
const ac = require('./acctconn');
test.after(() => { try { fs.rmSync(SB, { recursive: true, force: true }); } catch { /* best effort */ } });
fs.mkdirSync(path.dirname(ac.file()), { recursive: true });   // so every test can run alone (review 8)

function reset() { try { fs.rmSync(ac.file(), { force: true }); } catch { /* none */ } }

/* Captured from Claude Code 2.1.358 on 12-30 (the URLs replaced; one run in a project folder, one in an untrusted one). */
const IN_PROJECT = [
  'Checking MCP server health…',
  '',
  'claude.ai Claude Docs: https://example.invalid/mcp?key=SECRETKEY123 - ✔ Connected',
  'claude.ai Ramp: https://example.invalid/ramp - ⊘ Disabled for this project (re-enable via /mcp)',
  'plugin:discord:discord: bun run --cwd /Users/someone/.claude/plugins/cache/discord start - ✔ Connected',
  '',
].join('\n');
const UNTRUSTED = [
  'Checking MCP server health…',
  '',
  'claude.ai Claude Docs: https://example.invalid/mcp - ✔ Connected',
  'claude.ai Ramp: https://example.invalid/ramp - ✔ Connected',
  'plugin:discord:discord: bun run --cwd /Users/someone/x start - - Not checked (folder not trusted; run `claude` here)',
  '',
].join('\n');

test('the store is the sandbox', () => {
  assert.ok(store.ROOT.startsWith(SB), store.ROOT);
  assert.ok(ac.file().startsWith(SB));
});

test('parse: account connectors only, names and states, no URL', () => {
  assert.deepEqual(ac.parse(IN_PROJECT), { ok: true, rows: [{ name: 'Claude Docs', state: 'on' }, { name: 'Ramp', state: 'off' }] });
  assert.deepEqual(ac.parse(UNTRUSTED), { ok: true, rows: [{ name: 'Claude Docs', state: 'on' }, { name: 'Ramp', state: 'on' }] });
  assert.ok(!JSON.stringify(ac.parse(IN_PROJECT)).includes('SECRETKEY123'), 'the URL never survives the parse');
  assert.ok(!JSON.stringify(ac.parse(IN_PROJECT)).includes('discord'), 'a plugin server is not an account connector');
});

test('parse: an account with no connectors is none; an output we do not know is could-not-read, never none', () => {
  assert.deepEqual(ac.parse('No MCP servers configured. Use `claude mcp add` to add a server.\n'), { ok: true, rows: [] });
  assert.deepEqual(ac.parse('Checking MCP server health…\n\nplugin:x:x: run - ✔ Connected\n'), { ok: true, rows: [] });
  for (const not of ['', null, undefined, 'error: unknown command mcp', 'claude.ai Gmail: https://x - ✔ Connected']) {
    assert.deepEqual(ac.parse(not), { ok: false }, String(not));
  }
});

test('stateOf: no refusal reads as on', () => {
  assert.equal(ac.stateOf('✔ Connected'), 'on');
  assert.equal(ac.stateOf('⊘ Disabled for this project (re-enable via /mcp)'), 'off');
  assert.equal(ac.stateOf('⚠ Needs authentication'), 'needs-sign-in');
  assert.equal(ac.stateOf('✗ Failed to connect'), 'failed');
  assert.equal(ac.stateOf('✗ Disconnected'), 'failed');
  assert.equal(ac.stateOf('something new'), 'unknown');
  for (const k of ['on', 'off', 'needs-sign-in', 'failed', 'unknown']) assert.ok(ac.STATES[k], k);
});

test('read: nothing saved reads as never read, and refresh saves what it read, per account, without folders', async () => {
  reset();
  assert.deepEqual(ac.read(), { at: null, accounts: [] });
  assert.equal(ac.due(), true);
  const seen = [];
  const saved = await ac.refresh({
    now: () => 1000,
    accounts: () => [
      { dir: '/home/x/.claude', isDefault: true, label: null },
      { dir: '/home/x/.claude-work', isDefault: false, label: 'work' },
      { dir: '/home/x/.claude-key', isDefault: false, label: 'key', apiKey: true },
    ],
    run: (row) => { seen.push(row.label); return { stdout: row.isDefault ? UNTRUSTED : 'garbage' }; },
  });
  assert.deepEqual(seen, [null, 'work'], 'an api-key account has no Claude account connectors and is not run');
  assert.deepEqual(saved, ac.read());
  assert.deepEqual(ac.read(), { at: 1000, accounts: [
    { label: null, isDefault: true, ok: true, rows: [{ name: 'Claude Docs', state: 'on' }, { name: 'Ramp', state: 'on' }] },
    { label: 'work', isDefault: false, ok: false, rows: [] },
  ] });
  assert.ok(!fs.readFileSync(ac.file(), 'utf8').includes('/home/x'), 'no folder path is saved');
  /* One account could not be read ('work'), so it is retried after RETRY_MS, not REFRESH_MS. The in-memory hold is
     forgotten first, so this checks the saved file's rule and not the hold (review 8). */
  ac.forgetAttempt();
  assert.equal(ac.due(1000 + ac.RETRY_MS - 1), false);
  assert.equal(ac.due(1000 + ac.RETRY_MS), true);
  /* A second failing read in a row: back to REFRESH_MS, so a permanent failure is not retried every half hour. */
  assert.equal(JSON.parse(fs.readFileSync(ac.file(), 'utf8')).failStreak, 1);
  await ac.refresh({ now: () => 2000, accounts: () => [{ dir: '/w', label: 'work' }], run: () => ({ stdout: 'garbage' }) });
  assert.equal(JSON.parse(fs.readFileSync(ac.file(), 'utf8')).failStreak, 2);
  assert.equal(ac.due(2000 + ac.RETRY_MS), false);
  assert.equal(ac.due(2000 + ac.REFRESH_MS), true);
  await ac.refresh({ now: () => 3000, accounts: () => [{ dir: '/w', label: 'work' }], run: () => ({ stdout: UNTRUSTED }) });
  assert.equal(JSON.parse(fs.readFileSync(ac.file(), 'utf8')).failStreak, 0, 'a clean read ends the streak');
  /* Every account read: REFRESH_MS. */
  fs.writeFileSync(ac.file(), JSON.stringify({ at: 1000, accounts: [{ label: null, isDefault: true, ok: true, rows: [] }] }));
  assert.equal(ac.due(1000 + ac.REFRESH_MS - 1), false);
  assert.equal(ac.due(1000 + ac.REFRESH_MS), true);
  assert.ok(ac.RETRY_MS < ac.REFRESH_MS);
});

test('a saved file without failStreak: one failing read when it shows a failed account, none otherwise (review 7)', async () => {
  const fails = { accounts: () => [{ dir: '/w', label: 'w' }], run: () => ({ stdout: 'garbage' }) };
  fs.writeFileSync(ac.file(), JSON.stringify({ at: 1000, accounts: [{ label: null, isDefault: true, ok: true, rows: [] }] }));
  await ac.refresh({ ...fails, now: () => 5000 });
  assert.equal(JSON.parse(fs.readFileSync(ac.file(), 'utf8')).failStreak, 1, 'an all-ok file without the field: this failure is the first');
  ac.forgetAttempt();
  assert.equal(ac.due(5000 + ac.RETRY_MS - 1), false, 'not before RETRY_MS');
  assert.equal(ac.due(5000 + ac.RETRY_MS), true, 'so the one retry still happens');
  fs.writeFileSync(ac.file(), JSON.stringify({ at: 1000, accounts: [{ label: null, isDefault: true, ok: false, rows: [] }] }));
  await ac.refresh({ ...fails, now: () => 6000 });
  assert.equal(JSON.parse(fs.readFileSync(ac.file(), 'utf8')).failStreak, 2, 'a failed file without the field counted one already');
});

test('a save that fails still holds the timer back, so a full disk cannot make every tick a health check (review 7)', async () => {
  reset();
  fs.mkdirSync(ac.file());   // the rename onto a folder fails, as a full or read-only disk would
  try {
    const r = await ac.refresh({ now: () => 9000, accounts: () => [{ dir: '/a', isDefault: true }], run: () => ({ stdout: UNTRUSTED }) });
    assert.equal(ac.read().at, null, 'nothing was saved');
    assert.equal(r.checked, false, 'and the answer says so, rather than a time that was never written');
    assert.deepEqual(fs.readdirSync(path.dirname(ac.file())).filter((f) => f.endsWith('.tmp')), [], 'and no temp file is left behind');
    assert.equal(ac.due(9000 + 1), false, 'held right after the attempt');
    assert.equal(ac.due(9000 + ac.RETRY_MS), true, 'and due again after RETRY_MS');
  } finally { fs.rmSync(ac.file(), { recursive: true, force: true }); }
});

test('refresh: an account list that cannot be read keeps the saved list as it is', async () => {
  fs.writeFileSync(ac.file(), JSON.stringify({ at: 7, accounts: [{ label: null, isDefault: true, ok: true, rows: [{ name: 'Ramp', state: 'on' }] }] }));
  const r = await ac.refresh({ now: () => 50000, accounts: () => { throw new Error('unreadable'); }, run: () => { throw new Error('must not run'); } });
  assert.deepEqual(r, { at: 7, accounts: [{ label: null, isDefault: true, ok: true, rows: [{ name: 'Ramp', state: 'on' }] }], checked: false },
    'the saved list, marked unchecked, so the page says Could not check');
  assert.equal(ac.due(50000 + 1), false, 'the attempt holds the timer like any other');
  assert.equal(JSON.parse(fs.readFileSync(ac.file(), 'utf8')).at, 7, 'nothing was saved over it');
});

test('due: a clock set back since the last read or attempt does not stall the timer', () => {
  fs.writeFileSync(ac.file(), JSON.stringify({ at: 10 * ac.REFRESH_MS, accounts: [{ label: null, isDefault: true, ok: true, rows: [] }] }));
  ac.forgetAttempt();
  assert.equal(ac.due(ac.REFRESH_MS), true, 'saved in the future: due');
  assert.equal(ac.due(10 * ac.REFRESH_MS + 1), false, 'CONTROL: just after the saved time, not due');
});

test('due: an attempt stamped in the future (the clock set back since) does not hold the timer', async () => {
  reset();
  await ac.refresh({ now: () => 10 * ac.REFRESH_MS, accounts: () => [{ dir: '/a', isDefault: true }], run: () => ({ stdout: UNTRUSTED }) });
  fs.rmSync(ac.file(), { force: true });   // so only the in-memory hold can say no
  assert.equal(ac.due(ac.REFRESH_MS), true, 'the hold from a future attempt does not apply');
  assert.equal(ac.due(10 * ac.REFRESH_MS + 1), false, 'CONTROL: just after the attempt, held');
});

test('refresh: no account to ask saves nothing and answers unchecked', async () => {
  fs.writeFileSync(ac.file(), JSON.stringify({ at: 8, accounts: [{ label: null, isDefault: true, ok: true, rows: [] }] }));
  const r = await ac.refresh({ now: () => 60000, accounts: () => [] });
  assert.deepEqual(r, { at: 8, accounts: [{ label: null, isDefault: true, ok: true, rows: [] }], checked: false });
  assert.equal(JSON.parse(fs.readFileSync(ac.file(), 'utf8')).at, 8, 'nothing saved over it');
  fs.rmSync(ac.file(), { force: true });
  const r2 = await ac.refresh({ now: () => 70000, accounts: () => [] });
  assert.deepEqual(r2, { at: null, accounts: [], checked: false });
  assert.equal(fs.existsSync(ac.file()), false, 'and nothing saved when there was nothing');
  assert.equal(ac.due(70000 + 1), false, 'the no-account attempt holds the timer, so accounts.list() is not read every tick');
  assert.equal(ac.due(70000 + ac.RETRY_MS), true, 'CONTROL: and lets it go after RETRY_MS');
});

test('view: the saved list and whether a Claude account exists, api-key accounts not counted', () => {
  assert.equal(ac.view({ accounts: () => [] }).hasAccount, false);
  assert.equal(ac.view({ accounts: () => [{ dir: '/k', apiKey: true }] }).hasAccount, false);
  assert.equal(ac.view({ accounts: () => { throw new Error('x'); } }).hasAccount, null, 'not known, not false: the box is not hidden on it');
  const v = ac.view({ accounts: () => [{ dir: '/a', isDefault: true }] });
  assert.equal(v.hasAccount, true);
  assert.deepEqual({ at: v.at, accounts: v.accounts }, ac.read());
});

test('refresh: a run that throws reads as could-not-read for that account only', async () => {
  reset();
  await ac.refresh({
    accounts: () => [{ dir: '/a', isDefault: true }, { dir: '/b', label: 'b' }],
    run: (row) => { if (row.isDefault) throw new Error('boom'); return { stdout: UNTRUSTED }; },
  });
  const r = ac.read();
  assert.equal(r.accounts[0].ok, false);
  assert.equal(r.accounts[1].ok, true);
});

test('refresh: a second call while one runs joins it, so one press is one health check', async () => {
  reset();
  let runs = 0;
  let release;
  const gate = new Promise((r) => { release = r; });
  const deps = { accounts: () => [{ dir: '/a', isDefault: true }], run: async () => { runs += 1; await gate; return { stdout: UNTRUSTED }; } };
  const a = ac.refresh(deps);
  const b = ac.refresh(deps);
  assert.equal(a, b);
  release();
  await a;
  assert.equal(runs, 1);
});

test('parse: a connector line we cannot read makes it could-not-read, never a shorter list', () => {
  assert.deepEqual(ac.parse('Checking MCP server health…\n\nclaude.ai Gmail: - ✔ Connected\n'), { ok: true, rows: [{ name: 'Gmail', state: 'on' }] }, 'a line with no URL still reads');
  assert.deepEqual(ac.parse('Checking MCP server health…\n\nclaude.ai Docs: https://x - ✔ Connected\nclaude.ai Gmail (new shape)\n'), { ok: false });
  assert.deepEqual(ac.parse('Checking MCP server health…\n\nclaude.ai Docs: https://x ✔ Connected\n'), { ok: false });
});

test('refresh: a run that ended in an error is could-not-read even with a list printed (a timeout keeps partial output)', async () => {
  reset();
  await ac.refresh({ accounts: () => [{ dir: '/a', isDefault: true }], run: () => ({ stdout: UNTRUSTED, err: Object.assign(new Error('killed'), { killed: true, signal: 'SIGTERM' }) }) });
  assert.deepEqual(ac.read().accounts, [{ label: null, isDefault: true, ok: false, rows: [] }]);
});

test('trustedAbove: the folder or any folder above it trusted, an unreadable config counts as trusted, a missing one not', () => {
  const root = fs.mkdtempSync(path.join(SB, 'trust-'));
  const dir = path.join(root, 'a', 'b');
  fs.mkdirSync(dir, { recursive: true });
  const cfg = path.join(SB, 'cfg-' + Math.random().toString(36).slice(2) + '.json');
  const write = (projects) => fs.writeFileSync(cfg, JSON.stringify({ projects }));
  assert.equal(ac.trustedAbove(dir, cfg), false, 'no config: nothing is trusted');
  write({ [path.join(root, 'a')]: { hasTrustDialogAccepted: true } });
  assert.equal(ac.trustedAbove(dir, cfg), true, 'a parent trusted');
  write({ [fs.realpathSync(root)]: { hasTrustDialogAccepted: true } });
  assert.equal(ac.trustedAbove(dir, cfg), true, 'the real spelling of an ancestor trusted');
  write({ [path.join(root, 'a')]: { hasTrustDialogAccepted: false }, [path.join(root, 'a', 'b', 'c')]: { hasTrustDialogAccepted: true } });
  assert.equal(ac.trustedAbove(dir, cfg), false, 'a refused parent or a child does not count');
  fs.writeFileSync(cfg, '{not json');
  assert.equal(ac.trustedAbove(dir, cfg), true, 'unreadable: do not run');
});

test('mayRunForReal is the sign-out gate itself, so its arm-by-arm test covers this run too', () => {
  assert.equal(ac.mayRunForReal, require('./claudesignout').mayRunForReal);
});

test('mayRunForReal: never under the test runner', () => {
  assert.equal(ac.mayRunForReal(), false);
});

test('the real run: default account without CLAUDE_CONFIG_DIR, another with its own, each in a fresh folder that is removed', { skip: process.platform === 'win32' ? 'a shell-script stand-in for claude' : false }, async () => {
  const bin = path.join(SB, 'fakeclaude');
  fs.writeFileSync(bin, '#!/bin/sh\necho "Checking MCP server health…"\necho\necho "claude.ai CFG ${CLAUDE_CONFIG_DIR:-unset}: https://x - ✔ Connected"\ncase "$(pwd -P)" in "$EXPECT_TMP"/kosmos-acctconn-*) W=cwd-ok ;; *) W=cwd-bad ;; esac\n[ -z "$(ls -A)" ] && E=empty || E=notempty\necho "claude.ai $W $E $*: https://x - ✔ Connected"\n', { mode: 0o755 });
  const tmp = fs.mkdtempSync(path.join(SB, 'tmp-'));
  const before = process.env.AGENT_WORKFORCE_CLAUDE_BIN;
  const beforeCcd = process.env.CLAUDE_CONFIG_DIR;
  process.env.AGENT_WORKFORCE_CLAUDE_BIN = bin;
  process.env.CLAUDE_CONFIG_DIR = '/ambient/should-not-leak';
  process.env.EXPECT_TMP = fs.realpathSync(tmp);
  try {
    reset();
    const accounts = () => [{ dir: '/nohome-12022/.claude', isDefault: true }, { dir: '/nohome-12022/.claude-w', label: 'w' }];
    const r = await ac.refresh({ accounts, mayRun: true, tmp });
    assert.deepEqual(r.accounts.map((a) => a.rows.map((x) => x.name)), [
      ['CFG unset', 'cwd-ok empty mcp list'],
      ['CFG /nohome-12022/.claude-w', 'cwd-ok empty mcp list'],
    ]);
    assert.deepEqual(fs.readdirSync(tmp), [], 'each run folder is removed');
    /* The gate: not allowed, nothing runs. */
    const r2 = await ac.refresh({ accounts, mayRun: false, tmp });
    assert.deepEqual(r2.accounts.map((a) => a.ok), [false, false]);
    /* A trusted folder above the run folder: refused before claude starts. */
    const wdir = path.join(SB, 'nohome', '.claude-w');
    fs.mkdirSync(wdir, { recursive: true });
    fs.writeFileSync(path.join(wdir, '.claude.json'), JSON.stringify({ projects: { [tmp]: { hasTrustDialogAccepted: true } } }));
    fs.writeFileSync(bin, '#!/bin/sh\necho ran >> "' + path.join(SB, 'ran.txt') + '"\necho "Checking MCP server health…"\n', { mode: 0o755 });
    const r3 = await ac.refresh({ accounts: () => [{ dir: wdir, label: 'w' }], mayRun: true, tmp });
    assert.equal(r3.accounts[0].ok, false);
    assert.equal(fs.existsSync(path.join(SB, 'ran.txt')), false, 'claude never started under a trusted folder');
    await ac.refresh({ accounts: () => [{ dir: path.join(SB, 'nohome', '.claude-x'), label: 'x' }], mayRun: true, tmp });
    assert.equal(fs.existsSync(path.join(SB, 'ran.txt')), true, 'CONTROL: the same fake does start when nothing above is trusted');
    assert.deepEqual(fs.readdirSync(tmp), []);
  } finally {
    if (before === undefined) delete process.env.AGENT_WORKFORCE_CLAUDE_BIN; else process.env.AGENT_WORKFORCE_CLAUDE_BIN = before;
    if (beforeCcd === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = beforeCcd;
    delete process.env.EXPECT_TMP;
  }
});

test('the real run, round 2: sign-in variables stripped, the first untrusted base used, an empty list after a connected one is could-not-read, and no run without the gate', { skip: process.platform === 'win32' ? 'a shell-script stand-in for claude' : false }, async () => {
  const marker = path.join(SB, 'r2-ran.txt');
  const bin = path.join(SB, 'fakeclaude2');
  const write = (body) => fs.writeFileSync(bin, '#!/bin/sh\necho ran >> "' + marker + '"\necho "Checking MCP server health…"\necho\n' + body, { mode: 0o755 });
  const saved = {};
  for (const k of ['AGENT_WORKFORCE_CLAUDE_BIN', ...ac.AUTH_ENV]) saved[k] = process.env[k];
  process.env.AGENT_WORKFORCE_CLAUDE_BIN = bin;
  /* Written out here, not read from ac.AUTH_ENV, so a name dropped from the list turns this red (review 4). */
  const MUST_STRIP = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'CLAUDE_CODE_OAUTH_TOKEN',
    'ENABLE_CLAUDEAI_MCP_SERVERS', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY'];
  for (const k of MUST_STRIP) { if (!(k in saved)) saved[k] = process.env[k]; process.env[k] = 'leak-' + k; }
  try {
    /* 1. Every AUTH_ENV variable is gone in the run. */
    write('for v in ' + MUST_STRIP.join(' ') + '; do eval "x=\\${$v:-}"; [ -n "$x" ] && echo "claude.ai LEAK $v: https://x - ✔ Connected"; done\necho "claude.ai Docs: https://x - ✔ Connected"\n');
    const tmp = fs.mkdtempSync(path.join(SB, 'r2tmp-'));
    let r = await ac.refresh({ accounts: () => [{ dir: '/nohome-12022/.claude-a', label: 'a' }], mayRun: true, tmp });
    assert.deepEqual(r.accounts[0].rows, [{ name: 'Docs', state: 'on' }], 'no sign-in variable reached the run');
    /* 2. The first base a trusted folder covers is skipped; the next is used. */
    const acct = path.join(SB, 'acct-b');
    fs.mkdirSync(acct, { recursive: true });
    const trustedBase = fs.mkdtempSync(path.join(SB, 'trusted-'));
    const okBase = fs.mkdtempSync(path.join(SB, 'okbase-'));
    fs.writeFileSync(path.join(acct, '.claude.json'), JSON.stringify({ projects: { [trustedBase]: { hasTrustDialogAccepted: true } } }));
    write('case "$(pwd -P)" in "' + fs.realpathSync(okBase) + '"/*) echo "claude.ai in-ok-base: https://x - ✔ Connected" ;; *) echo "claude.ai elsewhere: https://x - ✔ Connected" ;; esac\n');
    r = await ac.refresh({ accounts: () => [{ dir: acct, label: 'b' }], mayRun: true, tmp: [trustedBase, okBase] });
    assert.deepEqual(r.accounts[0].rows.map((x) => x.name), ['in-ok-base']);
    assert.deepEqual([fs.readdirSync(trustedBase), fs.readdirSync(okBase)], [[], []], 'both run folders are removed');
    fs.rmSync(marker, { force: true });
    r = await ac.refresh({ accounts: () => [{ dir: acct, label: 'b' }], mayRun: true, tmp: [trustedBase] });
    assert.equal(r.accounts[0].ok, false, 'every base covered: refused');
    assert.equal(fs.existsSync(marker), false, 'and nothing started');
    /* 3. An empty list is None only for an account that never had a connected connector. */
    write('');
    r = await ac.refresh({ accounts: () => [{ dir: acct, label: 'b' }], mayRun: true, tmp: okBase });
    assert.deepEqual(r.accounts[0], { label: 'b', isDefault: false, ok: true, rows: [] }, 'never had one: None');
    fs.writeFileSync(path.join(acct, '.claude.json'), JSON.stringify({ claudeAiMcpEverConnected: ['claude.ai Gmail'] }));
    r = await ac.refresh({ accounts: () => [{ dir: acct, label: 'b' }], mayRun: true, tmp: okBase });
    assert.equal(r.accounts[0].ok, false, 'had one, now an empty list: could-not-read, never None');
    /* The config is readable when the run starts (so the trust check passes) and half written when it ends. */
    fs.writeFileSync(path.join(acct, '.claude.json'), JSON.stringify({}));
    write('printf "{half" > "' + path.join(acct, '.claude.json') + '"\n');
    fs.rmSync(marker, { force: true });
    r = await ac.refresh({ accounts: () => [{ dir: acct, label: 'b' }], mayRun: true, tmp: okBase });
    assert.equal(fs.existsSync(marker), true, 'the run did start (not refused by the trust check)');
    assert.equal(r.accounts[0].ok, false, 'a config that cannot be read after the run: could-not-read, never None');
    write('');
    fs.writeFileSync(path.join(acct, '.claude.json'), JSON.stringify({ claudeAiMcpEverConnected: [] }));
    r = await ac.refresh({ accounts: () => [{ dir: acct, label: 'b' }], mayRun: true, tmp: okBase });
    assert.equal(r.accounts[0].ok, true, 'CONTROL: a readable empty record is None');
    /* 4. Without an explicit mayRun the real gate decides, and under the test runner it says no. */
    fs.rmSync(marker, { force: true });
    r = await ac.refresh({ accounts: () => [{ dir: '/nohome-12022/.claude-a', label: 'a' }], tmp: okBase });
    assert.equal(r.accounts[0].ok, false);
    assert.equal(fs.existsSync(marker), false, 'the gate kept claude from starting');
    await ac.refresh({ accounts: () => [{ dir: '/nohome-12022/.claude-a', label: 'a' }], mayRun: true, tmp: okBase });
    assert.equal(fs.existsSync(marker), true, 'CONTROL: the same fake starts when the gate allows');
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});

test('runBases: only the system temp folder, on every platform (no folder other accounts can write to)', () => {
  assert.deepEqual(ac.runBases(), [os.tmpdir()]);
});

test('parse: free text in the state never carries the URL into the name (review 4)', () => {
  const H = 'Checking MCP server health…\n\n';
  const lines = [
    ['claude.ai Gmail: https://x.example/mcp?key=SECRET - ✘ Failed to connect: HTTP - 502', 'Gmail', 'failed'],
    ['claude.ai Gmail: https://x.example/mcp?key=SECRET - ✘ Failed to connect: - timeout', 'Gmail', 'failed'],
    ['claude.ai Gmail: https://x.example/mcp?key=SECRET - ! Needs authentication - run: /mcp - then retry', 'Gmail', 'needs-sign-in'],
    ['claude.ai Gmail: - ✘ Failed to connect: HTTP - 502', 'Gmail', 'failed'],
  ];
  for (const [line, name, state] of lines) {
    const r = ac.parse(H + line + '\n');
    assert.deepEqual(r, { ok: true, rows: [{ name, state }] }, line);
    assert.ok(!JSON.stringify(r).includes('SECRET'), line);
  }
  assert.deepEqual(ac.parse(H + 'claude.ai odd ftp://x name: - ✔ Connected\n'), { ok: false }, 'a name holding a URL is refused');
  for (const bad of ['claude.ai Foo: //x.com/?k=SECRET: - ✓ Connected', 'claude.ai Foo: example.com/m?key=SECRET: - ✓ Connected',
    'claude.ai Foo: - Bar: https://x/?token=SECRET - ✓ Connected', 'claude.ai Ask me? : - ✓ Connected', 'claude.ai Q=A: - ✓ Connected',
    'claude.ai a//b: - ✓ Connected']) {
    assert.deepEqual(ac.parse(H + bad + '\n'), { ok: false }, bad);
  }
  assert.deepEqual(ac.parse(H + 'claude.ai Docs: https://a - ✔ Connected\nclaude.ai docs: https://b - ⊘ Disabled\n').rows,
    [{ name: 'docs', state: 'off' }, { name: 'Docs', state: 'on' }].sort((a, b) => a.name.localeCompare(b.name)), 'names differing in case are two rows');
  assert.equal(ac.stateOf('✘ Failed to connect: authentication service unavailable'), 'failed');
  assert.equal(ac.stateOf('✔ Connected · tools fetch failed'), 'failed', 'connected but its tools failed is not On');
});

test('parse: a name holding ": " keeps it whole; more rows than the cap is could-not-read', () => {
  assert.deepEqual(ac.parse('Checking MCP server health…\n\nclaude.ai Acme: CRM: https://x - ✔ Connected\nclaude.ai Acme: Docs: https://y - ⊘ Disabled\n'),
    { ok: true, rows: [{ name: 'Acme: CRM', state: 'on' }, { name: 'Acme: Docs', state: 'off' }] });
  const many = ['Checking MCP server health…', ''];
  for (let i = 0; i < 201; i += 1) many.push('claude.ai C' + i + ': https://x - ✔ Connected');
  assert.deepEqual(ac.parse(many.join('\n')), { ok: false });
  assert.equal(ac.parse(many.slice(0, 202).join('\n')).rows.length, 200, 'CONTROL: exactly the cap reads');
});

test('read: a saved file of the wrong shape keeps only well-formed accounts and rows', () => {
  fs.writeFileSync(ac.file(), JSON.stringify({ at: 5, accounts: [
    { label: 'a', ok: true, rows: 'nope' },
    null,
    { label: 'b', ok: true, rows: [{ name: 'X', state: 'constructor' }, { name: 'Y', state: 'on' }, { name: 3, state: 'on' }] },
  ] }));
  assert.deepEqual(ac.read(), { at: 5, accounts: [{ label: 'b', isDefault: false, ok: true, rows: [{ name: 'Y', state: 'on' }] }] });
});

test('the real run: a child that never finishes is killed and answers could-not-read, its folder removed', { skip: process.platform === 'win32' ? 'a shell-script stand-in for claude' : false }, async () => {
  const bin = path.join(SB, 'fakehang');
  fs.writeFileSync(bin, '#!/bin/sh\necho "Checking MCP server health…"\nexec sleep 30\n', { mode: 0o755 });
  const tmp = fs.mkdtempSync(path.join(SB, 'hang-'));
  const before = process.env.AGENT_WORKFORCE_CLAUDE_BIN;
  process.env.AGENT_WORKFORCE_CLAUDE_BIN = bin;
  try {
    reset();
    const t0 = Date.now();
    const r = await ac.refresh({ accounts: () => [{ dir: '/nohome-12022/.claude-h', label: 'h' }], mayRun: true, tmp, timeoutMs: 60000, hardMs: 300 });
    assert.equal(r.accounts[0].ok, false);
    assert.ok(Date.now() - t0 < 5000, 'answered by the hard limit, not by the child');
    assert.deepEqual(fs.readdirSync(tmp), []);
  } finally {
    if (before === undefined) delete process.env.AGENT_WORKFORCE_CLAUDE_BIN; else process.env.AGENT_WORKFORCE_CLAUDE_BIN = before;
  }
});
