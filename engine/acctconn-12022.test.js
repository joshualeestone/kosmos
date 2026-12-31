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
  assert.ok(ac.file().startsWith(SB) && ac.runDir().startsWith(SB));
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
  assert.equal(ac.due(1000 + ac.REFRESH_MS - 1), false);
  assert.equal(ac.due(1000 + ac.REFRESH_MS), true);
});

test('view: the saved list and whether a Claude account exists, api-key accounts not counted', () => {
  assert.equal(ac.view({ accounts: () => [] }).hasAccount, false);
  assert.equal(ac.view({ accounts: () => [{ dir: '/k', apiKey: true }] }).hasAccount, false);
  assert.equal(ac.view({ accounts: () => { throw new Error('x'); } }).hasAccount, false);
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

test('the real run: default account without CLAUDE_CONFIG_DIR, another with its own, in our own empty folder', async () => {
  /* A fake claude that prints what it was given, through runners.resolveBin's override. */
  const bin = path.join(SB, 'fakeclaude');
  fs.writeFileSync(bin, '#!/bin/sh\necho "Checking MCP server health…"\necho\necho "claude.ai CFG=${CLAUDE_CONFIG_DIR:-unset}: https://x - ✔ Connected"\n[ "$(pwd -P)" = "$EXPECT_CWD" ] && W=cwd-ok || W=cwd-bad\necho "claude.ai $W $*: https://x - ✔ Connected"\n', { mode: 0o755 });
  const before = process.env.AGENT_WORKFORCE_CLAUDE_BIN;
  const beforeCcd = process.env.CLAUDE_CONFIG_DIR;
  process.env.AGENT_WORKFORCE_CLAUDE_BIN = bin;
  process.env.CLAUDE_CONFIG_DIR = '/ambient/should-not-leak';
  try {
    reset();
    fs.mkdirSync(ac.runDir(), { recursive: true });
    process.env.EXPECT_CWD = fs.realpathSync(ac.runDir());
    const r = await ac.refresh({ accounts: () => [{ dir: '/home/x/.claude', isDefault: true }, { dir: '/home/x/.claude-w', label: 'w' }] });
    const names = r.accounts.map((a) => a.rows.map((x) => x.name));
    assert.deepEqual(names[0], ['CFG=unset', 'cwd-ok mcp list']);
    assert.deepEqual(names[1], ['CFG=/home/x/.claude-w', 'cwd-ok mcp list']);
    assert.deepEqual(fs.readdirSync(ac.runDir()), [], 'the run folder stays empty');
  } finally {
    if (before === undefined) delete process.env.AGENT_WORKFORCE_CLAUDE_BIN; else process.env.AGENT_WORKFORCE_CLAUDE_BIN = before;
    if (beforeCcd === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = beforeCcd;
    delete process.env.EXPECT_CWD;
  }
}, { skip: process.platform === 'win32' ? 'a shell-script stand-in for claude' : false });
