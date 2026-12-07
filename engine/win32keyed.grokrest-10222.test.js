'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10222, the Windows half of #10221 (#9897): a Windows Grok turn's environment carries the same Grok settings as
 * the Mac launch, read from the same objects. The Mac launcher is pinned to GROK_COMPAT_OFF plus engine/grokcompat.js's
 * GROK_COMPAT_OFF_REST (create.test.js, #4426/#4446/#9897) and to GROK_AGENT_OFF; this file pins engine/win32keyed.js
 * turnEnv to exactly the same three, so a cell added to either list reaches both platforms or a test fails. Every arm
 * runs on any platform: the account module, the key door and the hook bridge are seams, so nothing real is read.
 *
 *   node --test engine/win32keyed.grokrest-10222.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const keyed = require('./win32keyed');
const { GROK_COMPAT_OFF_REST, GROK_AGENT_OFF } = require('./grokcompat');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-grokrest-10222-')));
const EXPECTED = { ...keyed.GROK_COMPAT_OFF, ...GROK_COMPAT_OFF_REST, ...GROK_AGENT_OFF };

function fakeAccounts(root, kindByDir) {
  return {
    defaultDir: () => path.join(root, 'default'),
    keyFile: (dir) => path.join(dir, '.key'),
    identityOf: (dir) => (kindByDir[dir] ? { authMode: kindByDir[dir] } : null),
  };
}
/* The GROK_* settings of an env, less GROK_HOME (the account's home, not a setting). */
const grokSettings = (env) => Object.fromEntries(Object.entries(env).filter(([k]) => k.startsWith('GROK_') && k !== 'GROK_HOME'));

test('the lists themselves: the 18 cells grok names (three families of six) plus GROK_SUBAGENTS=0, none twice', () => {
  const cells = Object.keys(EXPECTED).filter((k) => k !== 'GROK_SUBAGENTS');
  assert.equal(cells.length, 18);
  for (const fam of ['CLAUDE', 'CURSOR', 'CODEX']) {
    for (const cell of ['SKILLS', 'RULES', 'AGENTS', 'MCPS', 'HOOKS', 'SESSIONS']) {
      assert.ok(`GROK_${fam}_${cell}_ENABLED` in EXPECTED, `GROK_${fam}_${cell}_ENABLED is in neither list`);
    }
  }
  assert.deepEqual(Object.keys(keyed.GROK_COMPAT_OFF).filter((k) => k in GROK_COMPAT_OFF_REST), [], 'a cell in both lists');
  assert.equal(EXPECTED.GROK_SUBAGENTS, '0');
});

test('a Windows Grok turn (key, subscription and default account) sets settings deep-equal to the Mac launch\'s lists, overriding inherited ones', () => {
  const root = path.join(SANDBOX, 'accounts');
  const keyAcct = path.join(root, 'key'); const subAcct = path.join(root, 'sub');
  for (const d of [keyAcct, subAcct]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(keyAcct, '.key'), 'XAI-TEST\n');
  const mod = fakeAccounts(root, { [keyAcct]: 'apikey', [subAcct]: 'subscription' });
  for (const acct of [keyAcct, subAcct, null]) {
    const env = keyed.turnEnv('grok', { GROK_SUBAGENTS: '1', GROK_CODEX_HOOKS_ENABLED: 'true' }, acct, { grokAccounts: mod, doorDir: null, grokBridge: null });
    assert.deepEqual(grokSettings(env), EXPECTED, 'account ' + (acct ? path.basename(acct) : 'default') + ': the turn env and the Mac launch lists differ');
  }
});

test('the control: a Gemini turn gets none of the Grok settings', () => {
  const root = path.join(SANDBOX, 'gem');
  fs.mkdirSync(root, { recursive: true });
  const mod = fakeAccounts(root, {});
  const env = keyed.turnEnv('gemini', { KOSMOS_CONTROL_10222: 'kept' }, path.join(root, 'acct'), { geminiAccounts: mod, doorDir: null, bridge: null });
  assert.equal(env.KOSMOS_CONTROL_10222, 'kept', 'the control: the env the filter reads is the turn env');
  assert.deepEqual(grokSettings(env), {});
});
