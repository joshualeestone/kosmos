'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#8369: the Windows openers give a browser the PERSON's environment, read from the registry
   (engine/childenv.js winPersonEnv), not an allowlisted copy of the board's. The merge rules run on every host against
   a stand-in registry; the real read runs on a Windows host. "win32" is in this file's name, so the Windows CI job
   runs it. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const childenv = require('./childenv');

const row = (n, v, t = 'String') => ({ n, t, v });
const BOARD = { SystemRoot: 'C:\\Windows', PATH: 'C:\\kosmos\\runtime;C:\\Windows\\system32', USERPROFILE: 'C:\\Users\\ann',
  TEMP: 'C:\\board-temp', KOSMOS_AGENT_TOKEN: 'b'.repeat(32), BOARD_SECRET: 's' };

test.afterEach(() => childenv.setPersonEnvReaderForTests(null));

test('kosmos#8369: the person environment layers system, per-logon and user values, expands them, and merges PATH', () => {
  childenv.setPersonEnvReaderForTests(() => ({
    sys: [row('Path', '%SystemRoot%\\system32;%SystemRoot%', 'ExpandString'), row('PSModulePath', 'C:\\ps'), row('JAVA_HOME', 'C:\\sysjava')],
    vol: [row('APPDATA', 'C:\\Users\\ann\\AppData\\Roaming'), row('USERNAME', 'ann')],
    user: [row('Path', '%USERPROFILE%\\bin', 'ExpandString'), row('TEMP', '%USERPROFILE%\\AppData\\Local\\Temp', 'ExpandString'),
      row('JAVA_HOME', 'C:\\myjava'), row('OneDrive', 'C:\\Users\\ann\\OneDrive'), row('UNSET_REF', '%NO_SUCH_9%\\x', 'ExpandString')],
  }));
  const env = childenv.winPersonEnv(BOARD);
  assert.equal(env.PATH, 'C:\\Windows\\system32;C:\\Windows;C:\\Users\\ann\\bin', 'the system PATH then the person\'s, expanded; the board\'s PATH is gone');
  assert.equal(env.Path, undefined, 'one PATH, under the spelling it came with');
  assert.equal(env.TEMP, 'C:\\Users\\ann\\AppData\\Local\\Temp', 'the person\'s TEMP wins over the board\'s, expanded');
  assert.equal(env.JAVA_HOME, 'C:\\myjava', 'a user value wins over the system one');
  assert.equal(env.OneDrive, 'C:\\Users\\ann\\OneDrive', 'a name outside the opener list reaches the browser');
  assert.equal(env.PSModulePath, 'C:\\ps');
  assert.equal(env.APPDATA, 'C:\\Users\\ann\\AppData\\Roaming');
  assert.equal(env.UNSET_REF, '%NO_SUCH_9%\\x', 'an unknown %NAME% is left as written, as Windows does');
  assert.equal(env.SystemRoot, 'C:\\Windows', 'a name Windows keeps in no key still comes from the base list');
  assert.equal(env.KOSMOS_AGENT_TOKEN, undefined, 'never a board token');
  assert.equal(env.BOARD_SECRET, undefined, 'never a board variable');
});

test('kosmos#8369 review 1: a value may name one listed after it, and a %PATH% in the person Path is the system Path, never the board PATH', () => {
  childenv.setPersonEnvReaderForTests(() => ({
    sys: [row('Path', 'C:\\Windows\\system32')],
    vol: [],
    user: [row('Path', '%PATH%;%JAVA_HOME%\\bin', 'ExpandString'), row('JAVA_HOME', 'C:\\jdk'), row('TOOLS', '%JAVA_HOME%\\tools', 'ExpandString')],
  }));
  const env = childenv.winPersonEnv(BOARD);
  assert.equal(env.PATH, 'C:\\Windows\\system32;C:\\Windows\\system32;C:\\jdk\\bin', 'the person Path: %PATH% is the system one, and JAVA_HOME (listed after it) expanded');
  assert.ok(!env.PATH.includes('kosmos'), 'the board PATH reached the browser through %PATH%');
  assert.equal(env.TOOLS, 'C:\\jdk\\tools');
});

test('kosmos#8369 review 1: the per-logon values win over the person own (USERNAME, APPDATA), as Windows builds a logon', () => {
  childenv.setPersonEnvReaderForTests(() => ({ sys: [], user: [row('USERNAME', 'set-by-hand')], vol: [row('USERNAME', 'ann')] }));
  assert.equal(childenv.winPersonEnv(BOARD).USERNAME, 'ann');
});

test('kosmos#8369 review 1: a row spawn would refuse (a NUL, a name with =) is dropped and the rest still reach the browser', () => {
  childenv.setPersonEnvReaderForTests(() => ({ sys: [row('Path', 'C:\\w')], user: [row('BAD', 'a\u0000b'), row('A=B', 'x'), row('GOOD', 'g')] }));
  const env = childenv.winPersonEnv(BOARD);
  assert.equal(env.BAD, undefined);
  assert.equal(env['A=B'], undefined);
  assert.equal(env.GOOD, 'g');
  const cp = require('node:child_process');
  const r = cp.spawnSync(process.execPath, ['-e', 'process.exit(0)'], { env });
  assert.equal(r.error, undefined, 'the environment is one spawn accepts');
});

test('kosmos#8369: names are case-blind, one per name, the first spelling kept', () => {
  childenv.setPersonEnvReaderForTests(() => ({ sys: [row('TEMP', 'C:\\t1')], vol: [], user: [row('temp', 'C:\\t2'), row('Path', 'C:\\u')] }));
  const env = childenv.winPersonEnv({ SystemRoot: 'C:\\Windows', Temp: 'C:\\board', path: 'C:\\b' });
  assert.deepEqual(Object.keys(env).filter((k) => k.toLowerCase() === 'temp'), ['Temp']);
  assert.equal(env.Temp, 'C:\\t2');
  assert.deepEqual(Object.keys(env).filter((k) => k.toLowerCase() === 'path'), ['path']);
  assert.equal(env.path, 'C:\\u', 'no system PATH in the stand-in: the person\'s alone');
});

test('kosmos#8369: when the registry cannot be read, the opener gets exactly the list, as before (CONTROL: a good read differs)', () => {
  const list = childenv.winOpenerEnv(BOARD);
  for (const bad of [() => null, () => { throw new Error('boom'); }, () => ({}), () => ({ sys: 'x', user: [] }),
    () => ({ sys: [{ n: 'A', t: 'Binary', v: 'x' }], user: [] }), () => ({ sys: [], user: [{ n: '', t: 'String', v: 'x' }] })]) {
    childenv.setPersonEnvReaderForTests(bad);
    assert.deepEqual(childenv.winPersonEnv(BOARD), list, String(bad));
  }
  childenv.setPersonEnvReaderForTests(() => ({ sys: [row('OneDrive', 'C:\\od')], user: [] }));
  assert.notDeepEqual(childenv.winPersonEnv(BOARD), list, 'CONTROL: a good read changes the answer, so the equalities above are the fallback');
});

test('kosmos#8369: ConvertTo-Json gives a single row as an object, not an array; it is read the same', () => {
  childenv.setPersonEnvReaderForTests(() => ({ sys: row('OneDrive', 'C:\\od'), vol: null, user: row('JAVA_HOME', 'C:\\j') }));
  const env = childenv.winPersonEnv(BOARD);
  assert.equal(env.OneDrive, 'C:\\od');
  assert.equal(env.JAVA_HOME, 'C:\\j');
});

test('kosmos#8369: the Claude and OpenAI sign-in opener hands rundll32 the person environment', () => {
  childenv.setPersonEnvReaderForTests(() => ({ sys: [row('Path', 'C:\\Windows\\system32')], user: [row('OneDrive', 'C:\\od')] }));
  const [, , opts] = require('./win32signin').browserOpenCommand('https://example.test/x', BOARD);
  assert.equal(opts.env.OneDrive, 'C:\\od');
  assert.equal(opts.env.KOSMOS_AGENT_TOKEN, undefined);
});

test('kosmos#8369: expandWinVars expands case-blind and leaves an unknown name, and a lone percent sign, as written', () => {
  const look = (n) => ({ userprofile: 'C:\\Users\\ann' }[n.toLowerCase()] ?? null);
  assert.equal(childenv.expandWinVars('%UserProfile%\\x', look), 'C:\\Users\\ann\\x');
  assert.equal(childenv.expandWinVars('%nope%\\x', look), '%nope%\\x');
  assert.equal(childenv.expandWinVars('100% sure', look), '100% sure');
});

test('kosmos#8369: the synchronous form never reads the registry itself: with nothing cached it gives the list', () => {
  childenv.setPersonEnvReaderForTests(null);   // also empties the cache
  if (process.platform !== 'win32') assert.deepEqual(childenv.winPersonEnv(BOARD), childenv.winOpenerEnv(BOARD));
  const t0 = Date.now(); childenv.winPersonEnv(BOARD);
  assert.ok(Date.now() - t0 < 200, 'the synchronous form took ' + (Date.now() - t0) + ' ms, so it started something');
});

test('kosmos#8369: the async form gives the same as the sync one once read (a stand-in registry)', async () => {
  childenv.setPersonEnvReaderForTests(() => ({ sys: [row('OneDrive', 'C:\\od')], user: [] }));
  assert.deepEqual(await childenv.winPersonEnvAsync(BOARD), childenv.winPersonEnv(BOARD));
});

test('kosmos#8369: on a real Windows host the registry is read: the person TEMP folder exists, a registry-only name is there, and no board variable', { skip: process.platform === 'win32' ? false : 'needs a real Windows registry' }, async (t) => {
  /* kosmos#9440: 30 s for the read here (8 s for a person's open): a cold PowerShell on a loaded runner once took past
     8 s, and this arm then read the list. Within the runner's 60 s per test. */
  childenv.setPersonEnvReadTimeoutForTests(30000);
  t.after(() => childenv.setPersonEnvReadTimeoutForTests(8000));
  const marker = 'KOSMOS_8369_BOARD_ONLY';
  const env = await childenv.winPersonEnvAsync({ ...process.env, [marker]: 'board', KOSMOS_AGENT_TOKEN: 'c'.repeat(32) });
  const get = (name) => { const k = Object.keys(env).find((x) => x.toLowerCase() === name.toLowerCase()); return k ? env[k] : undefined; };
  assert.equal(get(marker), undefined, 'a board variable reached the person environment');
  assert.equal(get('KOSMOS_AGENT_TOKEN'), undefined, 'a board token reached the person environment');
  // CONTROL that the registry was read, not the list: PSModulePath is a system registry variable, and not in the list.
  assert.equal(childenv.WIN_OPENER_KEYS.some((k) => k.toLowerCase() === 'psmodulepath'), false, 'CONTROL: the list does not have it');
  assert.ok(get('PSModulePath'), 'PSModulePath (from HKLM) is missing, so the registry was not read: ' + JSON.stringify(childenv.lastPersonEnvReadForTests()));
  const temp = get('TEMP');
  assert.ok(temp && !temp.includes('%'), 'TEMP (a REG_EXPAND_SZ in HKCU) was not expanded: ' + temp);
  assert.ok(fs.existsSync(temp), 'the person TEMP folder does not exist: ' + temp);
  assert.match(get('PATH') || '', /system32/i, 'the merged PATH has no System32');
});
