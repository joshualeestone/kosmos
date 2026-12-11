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
const xmlFor = (name, dataRoot) => ({ ok: true, out: job.taskXml({ name, cwd: 'C:\\w', runner: 'claude', world: 'default', dataRoot }, {}) });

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
/* Exists: the temp parent and the live board's folder; the dead board's folder is gone. */
const world = new Set(['C:\\Temp', 'C:\\Temp\\live\\data', 'C:\\Temp\\live']);
const exists = (at) => world.has(at);

test('a task whose data folder is gone (its parent present) is deleted; a live test board\'s task is kept', () => {
  const dead = 'KosmosSandbox\\agent-zzdead', live = 'KosmosSandbox\\agent-zzlive';
  const calls = stub([dead, live], { [dead]: xmlFor('zzdead', 'C:\\Temp\\gone'), [live]: xmlFor('zzlive', 'C:\\Temp\\live\\data') });
  const r = job.sweepDeadSandboxTasks({ exists });
  assert.deepEqual(deletes(calls), [dead], JSON.stringify(calls));
  assert.deepEqual(r.swept.map((s) => s.path), [dead]);
  assert.ok(r.kept.some((k) => k.path === live && k.why === 'live-or-unplugged'), JSON.stringify(r.kept));
  assert.ok(!calls.some((c) => /Kosmos\\agent-ava/.test(c) && !c.startsWith('/Query /FO')), 'the person\'s task was touched: ' + JSON.stringify(calls));
});

test('kept: parent gone too (an unplugged drive), no data folder on the line, an unreadable definition, an odd path', () => {
  const unplugged = 'KosmosSandbox\\agent-zzusb', noRoot = 'KosmosSandbox\\agent-zznoroot', unread = 'KosmosSandbox\\agent-zzunread', odd = 'KosmosSandbox\\sub\\agent-x';
  const calls = stub([unplugged, noRoot, unread, odd], {
    [unplugged]: xmlFor('zzusb', 'E:\\kosmos-test\\data'),
    [noRoot]: xmlFor('zznoroot', undefined),
    [unread]: { ok: false, out: 'ERROR: Access is denied.' },
  });
  const r = job.sweepDeadSandboxTasks({ exists });
  assert.deepEqual(deletes(calls), [], JSON.stringify(calls));
  assert.deepEqual(r.swept, []);
  const why = Object.fromEntries(r.kept.map((k) => [k.path, k.why]));
  assert.equal(why[unplugged], 'live-or-unplugged');
  assert.equal(why[noRoot], 'no-root');
  assert.equal(why[unread], 'unread');
  assert.equal(why[odd], 'shape');
});

test('a sandboxed process deletes nothing and does not even list', () => {
  const dead = 'KosmosSandbox\\agent-zzdead';
  const calls = stub([dead], { [dead]: xmlFor('zzdead', 'C:\\Temp\\gone') });
  job.setSandboxGuard(true);
  process.env.AGENT_WORKFORCE_DATA = 'C:\\Temp\\me\\data';
  const r = job.sweepDeadSandboxTasks({ exists });
  assert.equal(r.known, false);
  assert.deepEqual(calls, [], JSON.stringify(calls));
});

test('at most `limit` deletions a call; the rest are kept for the next start', () => {
  const paths = ['a', 'b', 'c'].map((x) => 'KosmosSandbox\\agent-zz' + x);
  const defs = Object.fromEntries(paths.map((p, i) => [p, xmlFor('zz' + i, 'C:\\Temp\\gone' + i)]));
  const calls = stub(paths, defs);
  const r = job.sweepDeadSandboxTasks({ exists, limit: 2 });
  assert.equal(deletes(calls).length, 2, JSON.stringify(calls));
  assert.deepEqual(r.kept.map((k) => k.why), ['limit']);
});

test('an unreadable task list sweeps nothing and says so', () => {
  const calls = [];
  job.setRunner((args) => { calls.push(args.join(' ')); return { ok: false, out: 'ERROR: Access is denied.' }; });
  const r = job.sweepDeadSandboxTasks({ exists });
  assert.equal(r.known, false);
  assert.equal(deletes(calls).length, 0);
});

test('taskSpec still reads a line the same way after the shared token reader', () => {
  job.setRunner((args) => (args.includes('/XML') ? xmlFor('zzspec', 'C:\\Temp\\gone') : { ok: true, out: 'SUCCESS' }));
  const s = job.taskSpec('zzspec', 'default');
  assert.equal(s.known, true, JSON.stringify(s));
  assert.equal(s.spec.name, 'zzspec');
  assert.equal(s.spec.dataRoot, 'C:\\Temp\\gone');
  assert.equal(s.spec.cwd, 'C:\\w');
});
