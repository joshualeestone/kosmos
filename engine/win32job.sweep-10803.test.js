'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10803 slice 3: the person's board deletes a test agent's task (KosmosSandbox\, #10188) whose test board is
 * gone, read as: the data folder on its line (field 8, #9764) is missing while the folder that held it is present.
 * Removing an agent still only disables its task (Restore); this is about tasks whose test board no longer exists.
 *
 * Every arm runs against a STAND-IN schtasks (setRunner) and a stand-in `exists`; nothing reaches Task Scheduler.
 *
 *   node --test engine/win32job.sweep-10803.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const job = require('./win32job');

const row = (p) => '"\\' + p + '","N/A","Disabled"';
const listing = (paths) => ({ ok: true, out: [row('Microsoft\\Windows\\Defrag\\ScheduledDefrag'), row('Kosmos\\agent-ava'), ...paths.map(row)].join('\r\n') + '\r\n' });
/* A definition as taskXml writes it, so the sweep reads the same shape a real task carries. */
const xmlFor = (name, dataRoot, world) => ({ ok: true, out: job.taskXml({ name, cwd: 'C:\\w', runner: 'claude', world: world || 'default', dataRoot, node: 'C:\\nodes\\node.exe', supervisor: BOOT_OF[dataRoot] || 'C:\\Temp\\gone\\anchor\\supervisor-boot.js' }, {}) });
const BOOT_OF = {};

let saved;
test.beforeEach(() => { saved = { d: process.env.AGENT_WORKFORCE_DATA, h: process.env.AGENT_WORKFORCE_HOME }; delete process.env.AGENT_WORKFORCE_DATA; delete process.env.AGENT_WORKFORCE_HOME; });
test.afterEach(() => {
  for (const [k, v] of [['AGENT_WORKFORCE_DATA', saved.d], ['AGENT_WORKFORCE_HOME', saved.h]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  job.setRunner(null);
  job.setSandboxGuard(false);
});

function stub(paths, defs) {
  const calls = [];
  job.setRunner((args) => {
    const joined = args.join(' ');
    calls.push(joined);
    if (args[0] === '/Query' && !args.includes('/TN')) return listing(paths);
    if (args[0] === '/Query' && args.includes('/XML')) return defs[args[args.indexOf('/TN') + 1]] || { ok: false, out: 'ERROR: The system cannot find the file specified.' };
    return { ok: true, out: 'SUCCESS' };
  });
  return calls;
}
const deletes = (calls) => calls.filter((c) => c.startsWith('/Delete')).map((c) => c.split(' /TN ')[1]);
const TEMP = 'C:\\Users\\jo\\AppData\\Local\\Temp';
/* What is on disk: the temp folder, a live test board's folders, and an unsure read; everything else is missing. */
const present = new Set([TEMP, TEMP + '\\live', TEMP + '\\live\\data', TEMP + '\\live\\anchor\\supervisor-boot.js', 'E:\\kosmos-test\\data']);
const state = (at) => (at === TEMP + '\\denied\\data' ? 'unsure' : present.has(at) ? 'present' : 'missing');
const sweep = (extra) => job.sweepDeadSandboxTasks(Object.assign({ state, temp: TEMP, offset: 0 }, extra));
const dead = (leaf) => TEMP + '\\' + leaf + '\\data';
for (const leaf of ['gone', 'gone2', 'gone0', 'gone1', 'goneW', 'livebootgone']) BOOT_OF[dead(leaf)] = TEMP + '\\' + leaf + '\\anchor\\supervisor-boot.js';
BOOT_OF[TEMP + '\\live\\data'] = TEMP + '\\live\\anchor\\supervisor-boot.js';

test('a task whose test board is gone (data folder and startup file both missing, inside temp) is deleted; a live one is kept', async () => {
  const d = 'KosmosSandbox\\agent-zzdead', live = 'KosmosSandbox\\agent-zzlive';
  const calls = stub([d, live], { [d]: xmlFor('zzdead', dead('gone')), [live]: xmlFor('zzlive', TEMP + '\\live\\data') });
  const r = await sweep();
  assert.deepEqual(deletes(calls), [d], JSON.stringify(calls));
  assert.deepEqual(r.swept.map((x) => x.path), [d]);
  assert.ok(r.kept.some((k) => k.path === live && k.why === 'present'), JSON.stringify(r.kept));
});

test('a named world\'s task is read at its own field 8 and deleted when gone', async () => {
  const d = 'KosmosSandbox\\agent-' + require('./launchidentity').launchKey('zzw', 'work');
  const calls = stub([d], { [d]: xmlFor('zzw', dead('goneW'), 'work') });
  const r = await sweep();
  assert.equal(r.kept.filter((k) => k.why === 'name').length, 0, 'the named world\'s own path did not read back: ' + JSON.stringify(r));
  assert.equal(deletes(calls).length, 1, JSON.stringify(calls));
});

test('kept: outside temp (a drive, a mount), an unsure read, the startup file still there, no data folder, unreadable, odd path, a line naming another task', async () => {
  BOOT_OF[TEMP + '\\livebootgone2\\data'] = TEMP + '\\live\\anchor\\supervisor-boot.js';   // data gone, startup file present
  const t = {
    usb: ['KosmosSandbox\\agent-zzusb', xmlFor('zzusb', 'E:\\gone\\data'), 'not-temp'],
    denied: ['KosmosSandbox\\agent-zzden', xmlFor('zzden', TEMP + '\\denied\\data'), 'present'],
    boot: ['KosmosSandbox\\agent-zzboot', xmlFor('zzboot', TEMP + '\\livebootgone2\\data'), 'present'],
    noRoot: ['KosmosSandbox\\agent-zznoroot', xmlFor('zznoroot', undefined), 'no-root'],
    unread: ['KosmosSandbox\\agent-zzunread', { ok: false, out: 'ERROR: Access is denied.' }, 'unread'],
    other: ['KosmosSandbox\\agent-zzother', xmlFor('zzsomeoneelse', dead('gone2')), 'name'],
  };
  const odd = 'KosmosSandbox\\sub\\agent-x';
  const paths = Object.values(t).map((v) => v[0]).concat([odd]);
  const defs = Object.fromEntries(Object.values(t).map((v) => [v[0], v[1]]));
  const calls = stub(paths, defs);
  const r = await sweep();
  assert.deepEqual(deletes(calls), [], JSON.stringify(calls));
  const why = Object.fromEntries(r.kept.map((k) => [k.path, k.why]));
  for (const [p, , w] of Object.values(t)) assert.equal(why[p], w, p + ' ' + JSON.stringify(why));
  assert.equal(why[odd], 'shape');
});

test('the person\'s own task is outside the sweep even when its data folder is gone (the folder filter protects it)', async () => {
  const mine = 'Kosmos\\agent-zzmine';
  const calls = stub([mine], { [mine]: xmlFor('zzmine', dead('gone')) });
  const r = await sweep();
  assert.deepEqual(deletes(calls), []);
  assert.ok(!calls.some((c) => c.includes(mine)), JSON.stringify(calls));
  assert.equal(r.swept.length, 0);
});

test('a sandboxed process deletes nothing and does not even list', async () => {
  const d = 'KosmosSandbox\\agent-zzdead';
  const calls = stub([d], { [d]: xmlFor('zzdead', dead('gone')) });
  job.setSandboxGuard(true);
  process.env.AGENT_WORKFORCE_DATA = TEMP + '\\me\\data';
  const r = await sweep();
  assert.equal(r.known, false);
  assert.deepEqual(calls, [], JSON.stringify(calls));
});

test('at most `limit` deletions and `reads` definitions a call; the rest are kept for the next start', async () => {
  const paths = ['0', '1', '2'].map((x) => 'KosmosSandbox\\agent-zz' + x);
  const defs = Object.fromEntries(paths.map((p, i) => [p, xmlFor('zz' + i, dead('gone' + (i % 2)))]));
  let calls = stub(paths, defs);
  let r = await sweep({ limit: 2 });
  assert.equal(deletes(calls).length, 2, JSON.stringify(calls));
  assert.deepEqual(r.kept.map((k) => k.why), ['limit']);
  calls = stub(paths, defs);
  r = await sweep({ reads: 1 });
  assert.equal(new Set(calls.filter((c) => c.includes('/XML'))).size, 1, 'more than one task read (each read twice: before and just before the delete) ' + JSON.stringify(calls));
  assert.deepEqual(r.kept.map((k) => k.why), ['limit', 'limit']);
});

test('an unreadable task list sweeps nothing and says so', async () => {
  const calls = [];
  job.setRunner((args) => { calls.push(args.join(' ')); return { ok: false, out: 'ERROR: Access is denied.' }; });
  const r = await sweep();
  assert.equal(r.known, false);
  assert.equal(deletes(calls).length, 0);
});

test('taskSpec still reads a line the same way after the shared token reader', () => {
  job.setRunner((args) => (args.includes('/XML') ? xmlFor('zzspec', dead('gone')) : { ok: true, out: 'SUCCESS' }));
  const s = job.taskSpec('zzspec', 'default');
  assert.equal(s.known, true, JSON.stringify(s));
  assert.equal(s.spec.name, 'zzspec');
  assert.equal(s.spec.dataRoot, dead('gone'));
  assert.equal(s.spec.cwd, 'C:\\w');
});

test('review 2: temp edges: the temp folder itself and a sibling (Temp2) are kept; a different-case temp still matches', async () => {
  const self = 'KosmosSandbox\\agent-zzself', sib = 'KosmosSandbox\\agent-zzsib', cased = 'KosmosSandbox\\agent-zzcase';
  BOOT_OF[TEMP] = TEMP + '\\x\\supervisor-boot.js';
  BOOT_OF[TEMP + '2\\x\\data'] = TEMP + '2\\x\\supervisor-boot.js';
  BOOT_OF[TEMP.toUpperCase() + '\\zzcase\\data'] = TEMP.toUpperCase() + '\\zzcase\\supervisor-boot.js';
  const calls = stub([self, sib, cased], {
    [self]: xmlFor('zzself', TEMP), [sib]: xmlFor('zzsib', TEMP + '2\\x\\data'), [cased]: xmlFor('zzcase', TEMP.toUpperCase() + '\\zzcase\\data'),
  });
  const r = await sweep();
  const why = Object.fromEntries(r.kept.map((k) => [k.path, k.why]));
  assert.equal(why[self], 'not-temp', JSON.stringify(r));
  assert.equal(why[sib], 'not-temp', JSON.stringify(r));
  assert.deepEqual(deletes(calls), [cased], JSON.stringify(calls));
});

test('review 2: a task registered again between the read and the delete is kept', async () => {
  const d = 'KosmosSandbox\\agent-zzrace';
  let reads = 0;
  const calls = [];
  job.setRunner((args) => {
    calls.push(args.join(' '));
    if (args[0] === '/Query' && !args.includes('/TN')) return listing([d]);
    if (args.includes('/XML')) { reads += 1; return reads === 1 ? xmlFor('zzrace', dead('gone')) : xmlFor('zzrace', TEMP + '\\live\\data'); }
    return { ok: true, out: 'SUCCESS' };
  });
  const r = await sweep();
  assert.equal(reads, 2, JSON.stringify(calls));
  assert.deepEqual(deletes(calls), [], JSON.stringify(calls));
  assert.equal(r.kept[0].why, 'changed');
});

test('review 2: a delete Task Scheduler refuses is kept, with its sentence', async () => {
  const d = 'KosmosSandbox\\agent-zzref';
  job.setRunner((args) => {
    if (args[0] === '/Query' && !args.includes('/TN')) return listing([d]);
    if (args.includes('/XML')) return xmlFor('zzref', dead('gone'));
    if (args[0] === '/Delete') return { ok: false, out: 'ERROR: Access is denied.' };
    return { ok: true, out: 'SUCCESS' };
  });
  const r = await sweep();
  assert.equal(r.swept.length, 0);
  assert.match(r.kept[0].why, /would not remove it \(ERROR: Access is denied\.\)/);
});

test('review 2: an unsure read of the startup file keeps the task', async () => {
  const d = 'KosmosSandbox\\agent-zzunsure';
  const calls = stub([d], { [d]: xmlFor('zzunsure', dead('gone')) });
  const r = await sweep({ state: (at) => (at.endsWith('supervisor-boot.js') ? 'unsure' : state(at)) });
  assert.deepEqual(deletes(calls), []);
  assert.equal(r.kept[0].why, 'present');
});

test('review 3: a test board back at the same folder (same line) between the two reads is kept', async () => {
  const d = 'KosmosSandbox\\agent-zzback';
  let reads = 0;
  const calls = [];
  job.setRunner((args) => {
    calls.push(args.join(' '));
    if (args[0] === '/Query' && !args.includes('/TN')) return listing([d]);
    if (args.includes('/XML')) { reads += 1; return xmlFor('zzback', dead('gone')); }
    return { ok: true, out: 'SUCCESS' };
  });
  const r = await sweep({ state: (at) => (reads >= 2 && at === dead('gone') ? 'present' : state(at)) });
  assert.equal(reads, 2);
  assert.deepEqual(deletes(calls), [], JSON.stringify(calls));
  assert.equal(r.kept[0].why, 'present');
});

test('review 3: the walk starts where `offset` says, so a full read budget reaches different tasks', async () => {
  const paths = ['0', '1', '2'].map((x) => 'KosmosSandbox\\agent-zz' + x);
  const defs = Object.fromEntries(paths.map((p, i) => [p, xmlFor('zz' + i, dead('gone' + (i % 2)))]));
  const calls = stub(paths, defs);
  await sweep({ reads: 1, offset: 2 });
  assert.deepEqual([...new Set(calls.filter((c) => c.includes('/XML')))], ['/Query /TN ' + paths[2] + ' /XML'], JSON.stringify(calls));
});
