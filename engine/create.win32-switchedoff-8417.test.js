'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#8417: on Windows, an agent whose Scheduled Task is switched off shows as switched off.
 *
 * 🛑 THE DEFECT. `create.disabledJobsResult` had a Linux arm and otherwise took the launchctl arm, so on Windows it
 * answered `{ ok: false }` and `disabledJobs()` made that an empty set. The board's `jobSwitchedOff` was never true there, and a switched-off agent read as a plain stopped one.
 *
 * 🔑 THE PLATFORM IS INJECTED ('win32') so a Mac drives the arm, and win32job's runner is stubbed, so the real
 * schtasks is never asked. The scheduler below answers the two reads the arm makes: the folder list (CSV, one row per
 * task, with its localized Status word) and each task's definition (`/Query /XML`, the real writer's XML).
 *
 *   node --test engine/create.win32-switchedoff-8417.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/* SANDBOX EVERY ROOT BEFORE ANY REQUIRE (convention 2): store.ROOT freezes at require. */
const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'create-win32-switchedoff-')));
for (const d of ['home', 'data', 'workers', 'launch', 'projects']) fs.mkdirSync(path.join(SANDBOX, d), { recursive: true });
process.env.AGENT_WORKFORCE_HOME = path.join(SANDBOX, 'home');
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
delete process.env.AGENT_WORKFORCE_CLAUDE_CONFIG;
delete process.env.CLAUDE_CONFIG_DIR;
delete process.env.KOSMOS_WORLD;

const create = require('./create');
const job = require('./win32job');

const XML_ENV = { USERNAME: 'kitty', USERDOMAIN: 'BOX', SystemRoot: 'C:\\Windows' };
const NO_SUCH = { ok: false, out: 'ERROR: The system cannot find the file specified.' };

function taskFor(name, fields) {
  return { name, cwd: 'C:\\work\\' + name, node: 'C:\\n.exe', supervisor: 'C:\\s.js', ...fields };
}

/**
 * A Task Scheduler holding `tasks` (task name -> { spec, off, status }). `off` switches the definition off
 * (`<Enabled>false</Enabled>`); `status` is the CSV Status word (default Ready/Disabled from `off`). `o.listFails`
 * fails the folder query, `o.xmlFails` (a set of task names) fails those definition reads, `o.onXml(taskName)` runs before
 * each definition read. Returns the calls made.
 */
function scheduler(tasks, opts) {
  const o = opts || {};
  const calls = [];
  job.setRunner((args) => {
    calls.push(args.slice());
    const tn = args[args.indexOf('/TN') + 1];
    if (args[0] === '/Query' && args.includes('CSV')) {
      assert.equal(tn, 'Kosmos\\', 'the arm lists the Kosmos folder, not one task');
      if (o.listFails) return { ok: false, out: o.listFails };
      const names = Object.keys(tasks);
      if (!names.length) return { ok: false, out: 'ERROR: The system cannot find the file specified.' };
      return {
        ok: true,
        out: names.map((n) => {
          const t = tasks[n];
          const status = t.status || (t.off ? 'Disabled' : 'Ready');
          return `"\\${n}","N/A","${status}"`;
        }).concat(o.dupRows ? [`"\\${names[0]}","N/A","Ready"`] : []).join('\r\n') + '\r\n',
      };
    }
    if (args[0] === '/Query' && args.includes('/XML')) {
      if (o.onXml) o.onXml(tn);   // kosmos#11927: a test can make a read slow
      if (o.xmlFails && o.xmlFails.has(tn)) return { ok: false, out: 'ERROR: Access is denied.' };
      const t = tasks[tn];
      if (!t) return NO_SUCH;
      let xml = job.taskXml({ ...t.spec, enabled: !t.off }, XML_ENV);
      // `noArgs`: a definition whose argument line cannot be read (the spec half fails), its switch still readable.
      if (t.noArgs) xml = xml.replace(/<Arguments>[\s\S]*?<\/Arguments>/, '');
      // `unreadable`: a switch that is neither true nor false, so the definition says nothing about it.
      return { ok: true, out: t.unreadable
        ? xml.replace(/<Settings>([\s\S]*?)<\/Settings>/, (m, inner) => '<Settings>' + inner.replace(/<Enabled>(?:true|false)<\/Enabled>/, '') + '<Enabled>maybe</Enabled></Settings>')
        : xml };
    }
    return { ok: true, out: '' };
  });
  return calls;
}
const xmlReads = (calls) => calls.filter((a) => a[0] === '/Query' && a.includes('/XML')).map((a) => a[a.indexOf('/TN') + 1]);

test.after(() => {
  job.setRunner(null);
  delete process.env.KOSMOS_WORLD;
  try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ }
});

test('#8417 a switched-off task is in the set, a switched-on one is not, and launchctl is never asked', () => {
  const calls = scheduler({
    'Kosmos\\agent-ava': { spec: taskFor('ava'), off: true },
    'Kosmos\\agent-bo': { spec: taskFor('bo') },
  });
  let askedLaunchctl = 0;
  const launchctl = () => { askedLaunchctl += 1; throw new Error('launchctl asked on Windows'); };
  const r = create.disabledJobsResult(launchctl, 'win32');
  assert.equal(r.ok, true);
  assert.deepEqual([...r.jobs], ['ava']);
  assert.equal(askedLaunchctl, 0, 'the launchctl runner is never asked on Windows');
  assert.deepEqual([...create.disabledJobs('win32')], ['ava'], 'the board poll reads the same set');
  assert.ok(calls.some((a) => a[0] === '/Query' && a.includes('CSV')), 'CONTROL: the arm did ask Task Scheduler');
});

test('#8417 a folder that could not be listed is could-not-look, never "none switched off"', () => {
  scheduler({ 'Kosmos\\agent-ava': { spec: taskFor('ava'), off: true } }, { listFails: 'ERROR: Access is denied.' });
  assert.deepEqual(create.disabledJobsResult(undefined, 'win32'), { ok: false });
  assert.deepEqual([...create.disabledJobs('win32')], [], 'the board poll fails soft to an empty set');
});

test('#8417 a Task Scheduler read that throws is could-not-look, not a crash of the board poll', () => {
  job.setRunner(() => { throw new Error('schtasks exploded'); });
  assert.deepEqual(create.disabledJobsResult(undefined, 'win32'), { ok: false });
  assert.deepEqual([...create.disabledJobs('win32')], []);
});

test('#8417 an empty Kosmos folder is a real "none switched off"', () => {
  scheduler({});
  const r = create.disabledJobsResult(undefined, 'win32');
  assert.equal(r.ok, true);
  assert.equal(r.jobs.size, 0);
});

test('#8417 a task switched off by hand is seen at the next poll, and an unchanged one costs no definition read', () => {
  const tasks = { 'Kosmos\\agent-ava': { spec: taskFor('ava') }, 'Kosmos\\agent-bo': { spec: taskFor('bo') } };
  const calls = scheduler(tasks);
  assert.equal(create.disabledJobsResult(undefined, 'win32').jobs.size, 0, 'both on at first');
  assert.deepEqual(xmlReads(calls).sort(), ['Kosmos\\agent-ava', 'Kosmos\\agent-bo'], 'first sight reads each definition once');

  calls.length = 0;
  assert.equal(create.disabledJobsResult(undefined, 'win32').jobs.size, 0);
  assert.deepEqual(xmlReads(calls), [], 'an unchanged Status word is answered from the cache: one folder query per poll');

  // Switched off in Task Scheduler: no Kosmos disable ran, so nothing busted the cache. The Status word moved.
  tasks['Kosmos\\agent-ava'].off = true;
  calls.length = 0;
  assert.deepEqual([...create.disabledJobsResult(undefined, 'win32').jobs], ['ava'], 'the hand switch-off is seen');
  assert.deepEqual(xmlReads(calls), ['Kosmos\\agent-ava'], 'only the task whose word changed is read again');

  // And switched back on by hand.
  tasks['Kosmos\\agent-ava'].off = false;
  assert.equal(create.disabledJobsResult(undefined, 'win32').jobs.size, 0, 'switched back on, it leaves the set');
});

test('#8417 the Status word is compared, never read: a German Windows works the same', () => {
  const tasks = { 'Kosmos\\agent-ava': { spec: taskFor('ava'), status: 'Bereit' } };
  scheduler(tasks);
  assert.equal(create.disabledJobsResult(undefined, 'win32').jobs.size, 0);
  tasks['Kosmos\\agent-ava'].off = true;
  tasks['Kosmos\\agent-ava'].status = 'Deaktiviert';
  assert.deepEqual([...create.disabledJobsResult(undefined, 'win32').jobs], ['ava']);
  // CONTROL: the word alone says nothing. "Disabled" over a definition that is on is not switched off.
  scheduler({ 'Kosmos\\agent-cy': { spec: taskFor('cy'), status: 'Disabled' } });
  assert.equal(create.disabledJobsResult(undefined, 'win32').jobs.size, 0, 'the definition decides, not the word');
});

test('#8417 one definition that could not be read is left out; the rest still answer', () => {
  scheduler({
    'Kosmos\\agent-ava': { spec: taskFor('ava'), off: true },
    'Kosmos\\agent-bo': { spec: taskFor('bo'), off: true },
  }, { xmlFails: new Set(['Kosmos\\agent-bo']) });
  const r = create.disabledJobsResult(undefined, 'win32');
  assert.equal(r.ok, true);
  assert.deepEqual([...r.jobs], ['ava'], 'an unread task is not said to be off');
});

test('#8417 a definition whose switch could not be read is not said to be off', () => {
  scheduler({ 'Kosmos\\agent-ava': { spec: taskFor('ava'), off: true, unreadable: true } });
  assert.equal(job.cachedTaskSpec('ava').enabled, undefined, 'CONTROL: the fixture really is unreadable');
  assert.equal(create.disabledJobsResult(undefined, 'win32').jobs.size, 0);
});

test('#8417 the switch is read even when the argument line is not, and a failed read is not asked again at once', () => {
  const tasks = { 'Kosmos\\agent-ava': { spec: taskFor('ava'), off: true, noArgs: true } };
  scheduler(tasks);
  assert.equal(job.cachedTaskSpec('ava').known, false, 'CONTROL: the definition really cannot be read as a spec');
  assert.deepEqual([...create.disabledJobsResult(undefined, 'win32').jobs], ['ava'], 'its switch still says off');

  const again = scheduler({ 'Kosmos\\agent-bo': { spec: taskFor('bo'), off: true } }, { xmlFails: new Set(['Kosmos\\agent-bo']) });
  create.disabledJobsResult(undefined, 'win32');
  assert.equal(xmlReads(again).length, 1, 'first sight asks once');
  again.length = 0;
  create.disabledJobsResult(undefined, 'win32');
  assert.deepEqual(xmlReads(again), [], 'a failed read is not asked again on the next poll');
});

test('#8417 a failed read is asked again a minute later, and a read one ten minutes later', () => {
  let t = 1000000;
  job.setRunner(null);
  const opts = { xmlFails: new Set(['Kosmos\\agent-ava']) };
  const calls = scheduler({ 'Kosmos\\agent-ava': { spec: taskFor('ava'), off: true } }, opts);
  job.setRunningClock(() => t);
  try {
    assert.equal(create.disabledJobsResult(undefined, 'win32').jobs.size, 0, 'unread: not said to be off');
    opts.xmlFails.clear();   // the next read would answer
    t += 59999;
    calls.length = 0;
    assert.equal(create.disabledJobsResult(undefined, 'win32').jobs.size, 0);
    assert.deepEqual(xmlReads(calls), [], 'not before the minute is up');
    t += 1;
    assert.deepEqual([...create.disabledJobsResult(undefined, 'win32').jobs], ['ava'], 'retried at the minute, it says off');
    calls.length = 0;
    t += 599999;
    create.disabledJobsResult(undefined, 'win32');
    assert.deepEqual(xmlReads(calls), [], 'a switch that WAS read is not asked again before ten minutes');
    t += 1;
    create.disabledJobsResult(undefined, 'win32');
    assert.deepEqual(xmlReads(calls), ['Kosmos\\agent-ava'], 'and is asked again at ten minutes, though its word never moved');
  } finally { job.setRunningClock(null); }
});

test('#8417 at most four definitions are read per poll; the rest fill in on later polls', () => {
  const tasks = {};
  for (const n of ['a1', 'a2', 'a3', 'a4', 'a5', 'a6']) tasks['Kosmos\\agent-' + n] = { spec: taskFor(n), off: true };
  const calls = scheduler(tasks);
  assert.equal(create.disabledJobsResult(undefined, 'win32').jobs.size, 4, 'four read on the first poll');
  assert.equal(xmlReads(calls).length, 4);
  calls.length = 0;
  assert.equal(create.disabledJobsResult(undefined, 'win32').jobs.size, 6, 'the other two on the next');
  assert.equal(xmlReads(calls).length, 2);
  // A word that moves past the cap drops what was read under the old word rather than reporting it.
  for (const n of ['a1', 'a2', 'a3', 'a4', 'a5', 'a6']) { tasks['Kosmos\\agent-' + n].off = false; tasks['Kosmos\\agent-' + n].status = 'Ready'; }
  assert.equal(create.disabledJobsResult(undefined, 'win32').jobs.size, 0, 'the four re-read say on, the two unread are not said off');
});

test('#8417 a task listed twice is one task: one definition read', () => {
  const calls = scheduler({ 'Kosmos\\agent-ava': { spec: taskFor('ava'), off: true } }, { dupRows: true });
  assert.deepEqual([...create.disabledJobsResult(undefined, 'win32').jobs], ['ava']);
  assert.equal(xmlReads(calls).length, 1);
});

test('#8417 Kosmos\'s own disable and enable are seen at the next poll, even with the Status word unchanged', () => {
  const tasks = { 'Kosmos\\agent-ava': { spec: taskFor('ava'), status: 'Ready' } };
  const calls = scheduler(tasks);
  assert.equal(create.disabledJobsResult(undefined, 'win32').jobs.size, 0);
  tasks['Kosmos\\agent-ava'].off = true;   // the word stays 'Ready'
  assert.equal(create.disabledJobsResult(undefined, 'win32').jobs.size, 0, 'CONTROL: a flip nobody announced waits for the recheck');
  assert.equal(job.disable('ava').ok, true);
  calls.length = 0;
  assert.deepEqual([...create.disabledJobsResult(undefined, 'win32').jobs], ['ava'], 'disable forgot the remembered switch');
  assert.deepEqual(xmlReads(calls), ['Kosmos\\agent-ava']);
  tasks['Kosmos\\agent-ava'].off = false;
  assert.equal(job.enable('ava').ok, true);
  assert.equal(create.disabledJobsResult(undefined, 'win32').jobs.size, 0, 'and enable did too');
});

test('#8417 one folder listing serves list() and the switched-off read on the same poll', () => {
  const calls = scheduler({ 'Kosmos\\agent-ava': { spec: taskFor('ava'), off: true } });
  job.setPresenceTtl(2000);
  try {
    const csv = () => calls.filter((a) => a.includes('CSV')).length;
    assert.deepEqual([...job.list().names], ['ava']);
    assert.deepEqual([...create.disabledJobsResult(undefined, 'win32').jobs], ['ava']);
    assert.equal(csv(), 1, 'the second read is answered from the listing the first made');
    job.disable('ava');   // anything but a read forgets it
    job.list();
    assert.equal(csv(), 2);
  } finally { job.setPresenceTtl(null); }
});

test('#8417 the step forms forget the listing too, and a listing is never served to another world', () => {
  const calls = scheduler({ 'Kosmos\\agent-ava': { spec: taskFor('ava') }, 'Kosmos\\agent-bo+qa': { spec: taskFor('bo') } });
  job.setPresenceTtl(2000);
  try {
    const csv = () => calls.filter((a) => a.includes('CSV')).length;
    job.setAnchorer(() => ({ ok: true, node: 'C:\\Anchor\\node.exe', boot: 'C:\\Anchor\\boot.js' }));
    job.list();
    for (const [label, step] of [['startSteps', job.startSteps('ava')], ['endSteps', job.endSteps('ava')], ['installSteps', job.installSteps(taskFor('ava'))]]) {
      const before = csv();
      const first = step.next();   // runs up to its spawn
      try {
        assert.ok(first.value && first.value.exec, label + ' reached its spawn (CONTROL)');
        job.list();
        assert.equal(csv(), before + 1, label + ': a step that changes a task makes the next listing ask again');
      } finally { step.return(); }   // installSteps' finally unlinks its definition file
    }
    assert.deepEqual([...job.list().names], ['ava']);
    process.env.KOSMOS_WORLD = 'qa';
    assert.deepEqual([...job.list().names], ['bo'], 'Kosmos "qa" asks again and gets its own task, not the default world\'s listing');
  } finally { delete process.env.KOSMOS_WORLD; job.setPresenceTtl(null); job.setAnchorer(null); }
});

test('#8417 a task that left the folder and came back is read again', () => {
  const tasks = { 'Kosmos\\agent-ava': { spec: taskFor('ava') } };
  const calls = scheduler(tasks);
  create.disabledJobsResult(undefined, 'win32');
  delete tasks['Kosmos\\agent-ava'];
  tasks['Kosmos\\agent-bo'] = { spec: taskFor('bo') };
  create.disabledJobsResult(undefined, 'win32');
  tasks['Kosmos\\agent-ava'] = { spec: taskFor('ava'), off: true, status: 'Ready' };   // same word as before it left
  calls.length = 0;
  assert.deepEqual([...create.disabledJobsResult(undefined, 'win32').jobs], ['ava'], 'its new switch is read, not the remembered one');
  assert.deepEqual(xmlReads(calls), ['Kosmos\\agent-ava']);
});

test('#8417 another Kosmos\'s task in the same folder is not this board\'s', () => {
  scheduler({
    'Kosmos\\agent-ava+qa': { spec: taskFor('ava'), off: true },
    'Kosmos\\agent-bo': { spec: taskFor('bo'), off: true },
  });
  assert.deepEqual([...create.disabledJobsResult(undefined, 'win32').jobs], ['bo']);
});

test('#8417 the Windows sentence names Task Scheduler and the task, not System Settings', () => {
  const off = new Set(['ava']);
  const t = create.switchedOffSentence('ava', off, 'win32');
  assert.match(t, /switched off in Task Scheduler/);
  assert.match(t, /find agent-ava in the Kosmos folder and choose Enable/);
  assert.doesNotMatch(t, /System Settings|Login Items/);
  assert.doesNotMatch(t, /\.$/, 'the row adds its own full stop');
  assert.equal(create.switchedOffSentence('bo', off, 'win32'), null, 'CONTROL: not switched off, no sentence');
  // CONTROL: the Mac sentence is unchanged.
  assert.match(create.switchedOffSentence('ava', off, 'darwin'), /System Settings under Login Items/);
});

test('#8417 in a named Kosmos the sentence names that world\'s task', () => {
  process.env.KOSMOS_WORLD = 'qa';
  try {
    assert.match(create.switchedOffSentence('ava', new Set(['ava']), 'win32'), /find agent-ava\+qa in the Kosmos folder/);
  } finally { delete process.env.KOSMOS_WORLD; }
});

test('kosmos#11825: the tasks whose switch has not been read are named, so a caller never reads them as on', () => {
  scheduler({
    'Kosmos\\agent-cy': { spec: taskFor('cy'), off: true },
    'Kosmos\\agent-di': { spec: taskFor('di') },
  }, { xmlFails: new Set(['Kosmos\\agent-di']) });
  const r = create.disabledJobsResult(undefined, 'win32');
  assert.deepEqual([[...r.jobs], [...r.unread]], [['cy'], ['di']], 'a failed read is unread, a read one is not');
  // past the per-call budget: the ones not reached yet are unread too, and a later call reaches them
  const many = {};
  for (const n of ['e1', 'e2', 'e3', 'e4', 'e5', 'e6']) many['Kosmos\\agent-' + n] = { spec: taskFor(n) };
  scheduler(many);
  const first = create.disabledJobsResult(undefined, 'win32');
  assert.equal(first.unread.size, 2, 'four read per call, two left: ' + [...first.unread].join(' '));
  assert.equal(create.disabledJobsResult(undefined, 'win32').unread.size, 0, 'CONTROL: the next call reads the rest');
});

test('kosmos#11927: an all-read takes every switch in one call, while the poll keeps its four', () => {
  const tasks = {};
  for (const n of ['g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7', 'g8', 'g9', 'g10']) tasks['Kosmos\\agent-' + n] = { spec: taskFor(n), status: 'Running' };
  tasks['Kosmos\\agent-g3'].off = true;
  let calls = scheduler(tasks);
  const poll = create.disabledJobsResult(undefined, 'win32');
  assert.equal(xmlReads(calls).length, 4, 'CONTROL: the poll still reads four definitions per call');
  assert.equal(poll.unread.size, 6, 'CONTROL: and leaves the other six unread');
  calls.length = 0;
  const whole = create.disabledJobsResult(undefined, 'win32', { all: true });
  assert.equal(whole.unread.size, 0, 'every switch is read: ' + [...whole.unread].join(' '));
  assert.deepEqual([...whole.jobs], ['g3'], 'and the switched-off one is said');
  assert.equal(xmlReads(calls).length, 6, 'only the six not read yet are asked, not the four the poll read');
});

test('kosmos#11927: an all-read asks again at once for a switch that could not be read, and still names it if it fails', () => {
  const opts = { xmlFails: new Set(['Kosmos\\agent-h1']) };
  const calls = scheduler({ 'Kosmos\\agent-h1': { spec: taskFor('h1'), off: true }, 'Kosmos\\agent-h2': { spec: taskFor('h2') } }, opts);
  assert.deepEqual([...create.disabledJobsResult(undefined, 'win32').unread], ['h1'], 'the poll could not read it');
  calls.length = 0;
  assert.deepEqual([...create.disabledJobsResult(undefined, 'win32').unread], ['h1'], 'CONTROL: a poll does not ask again before the minute');
  assert.deepEqual(xmlReads(calls), []);
  assert.deepEqual([...create.disabledJobsResult(undefined, 'win32', { all: true }).unread], ['h1'], 'still failing: still named unread, never on');
  assert.deepEqual(xmlReads(calls), ['Kosmos\\agent-h1'], 'the all-read asked it again at once');
  opts.xmlFails.clear();
  calls.length = 0;
  const r = create.disabledJobsResult(undefined, 'win32', { all: true });
  assert.deepEqual([[...r.jobs], [...r.unread]], [['h1'], []], 'answering now, it is read and said off');
});

test('kosmos#11927: with old tasks first in the folder, an all-read reads only the named agents, and the poll keeps its cap', () => {
  const tasks = {};
  for (let i = 0; i < 20; i += 1) tasks['Kosmos\\agent-aold' + String(i).padStart(2, '0')] = { spec: taskFor('aold' + i), off: true, status: 'Disabled' };
  for (const n of ['zlive1', 'zlive2', 'zlive3']) tasks['Kosmos\\agent-' + n] = { spec: taskFor(n), status: 'Running' };
  const calls = scheduler(tasks);
  const poll = create.disabledJobsResult(undefined, 'win32');
  assert.ok(['zlive1', 'zlive2', 'zlive3'].every((n) => poll.unread.has(n)), 'CONTROL: the poll reaches old tasks first and leaves the live ones unread');
  calls.length = 0;
  const r = create.disabledJobsResult(undefined, 'win32', { all: true, names: ['zlive1', 'zlive2', 'zlive3'] });
  assert.ok(['zlive1', 'zlive2', 'zlive3'].every((n) => !r.unread.has(n)), 'the named agents are all read: ' + [...r.unread].filter((n) => n.startsWith('z')).join(' '));
  assert.deepEqual(xmlReads(calls).sort(), ['Kosmos\\agent-zlive1', 'Kosmos\\agent-zlive2', 'Kosmos\\agent-zlive3'], 'only the three named, no capped read of an old task');
  calls.length = 0;
  create.disabledJobsResult(undefined, 'win32');
  assert.equal(xmlReads(calls).length, 4, 'CONTROL: the next poll still reads its four');
});

test('kosmos#11927: past the deadline nothing more is asked, and the named agents not read are never said on', () => {
  const tasks = {};
  for (let i = 0; i < 8; i += 1) tasks['Kosmos\\agent-bold' + i] = { spec: taskFor('bold' + i), off: true, status: 'Disabled' };
  for (const n of ['ylive1', 'ylive2']) tasks['Kosmos\\agent-' + n] = { spec: taskFor(n), status: 'Running' };
  const calls = scheduler(tasks);
  const late = create.disabledJobsResult(undefined, 'win32', { all: true, names: ['ylive1', 'ylive2'], deadline: Date.now() - 1 });
  assert.deepEqual(xmlReads(calls), [], 'no definition is read past the deadline, capped or named');
  assert.deepEqual(late, { ok: false }, 'the named ones not reached are not known, never said on');
  calls.length = 0;
  const inTime = create.disabledJobsResult(undefined, 'win32', { all: true, names: ['ylive1', 'ylive2'], deadline: Date.now() + 60000 });
  assert.ok(!inTime.unread.has('ylive1') && !inTime.unread.has('ylive2'), 'CONTROL: in time, the same call reads them');
});

test('kosmos#11927: an all-read reads a named switch again, so one turned off under the same Status word is seen', () => {
  const tasks = { 'Kosmos\\agent-xa': { spec: taskFor('xa'), status: 'Running' }, 'Kosmos\\agent-xb': { spec: taskFor('xb'), status: 'Running' } };
  const calls = scheduler(tasks);
  assert.deepEqual([...create.disabledJobsResult(undefined, 'win32').jobs], [], 'the poll reads both on');
  tasks['Kosmos\\agent-xa'].off = true;   // switched off in Task Scheduler while it runs: the Status word stays Running
  calls.length = 0;
  assert.deepEqual([...create.disabledJobsResult(undefined, 'win32').jobs], [], 'CONTROL: the poll keeps what it read for ten minutes');
  assert.deepEqual(xmlReads(calls), []);
  const r = create.disabledJobsResult(undefined, 'win32', { all: true, names: ['xa'] });
  assert.deepEqual([...r.jobs], ['xa'], 'the all-read reads it again and says it off');
  assert.deepEqual(xmlReads(calls), ['Kosmos\\agent-xa'], 'and asks only the named one');
});

test('kosmos#11927: an all-read past its deadline lists nothing and says it does not know; one with no names reads nothing', () => {
  const calls = scheduler({ 'Kosmos\\agent-wa': { spec: taskFor('wa'), status: 'Running' } });
  assert.deepEqual(create.disabledJobsResult(undefined, 'win32', { all: true, names: ['wa'], deadline: Date.now() - 1 }), { ok: false }, 'unknown, never "none off"');
  assert.deepEqual(calls, [], 'not even the folder listing was asked');
  const none = create.disabledJobsResult(undefined, 'win32', { all: true, names: [] });
  assert.deepEqual([none.ok, none.jobs.size, none.unread.size, calls.length], [true, 0, 0, 0], 'nothing named: nothing asked');
  const inTime = create.disabledJobsResult(undefined, 'win32', { all: true, names: ['wa'], deadline: Date.now() + 60000 });
  assert.deepEqual([inTime.ok, xmlReads(calls)], [true, ['Kosmos\\agent-wa']], 'CONTROL: in time, the listing and the named read are asked');
});

test('kosmos#11927: when the time runs out partway, the named agents not reached are said unread, never on or off from memory', () => {
  const tasks = {};
  for (const n of ['va', 'vb', 'vc']) tasks['Kosmos\\agent-' + n] = { spec: taskFor(n), status: 'Running' };
  tasks['Kosmos\\agent-vc'].off = true;
  const o = {};
  const calls = scheduler(tasks, o);
  const first = create.disabledJobsResult(undefined, 'win32', { all: true, names: ['va', 'vb', 'vc'] });
  assert.deepEqual([[...first.jobs], [...first.unread]], [['vc'], []], 'CONTROL: in time, all three are read and vc is off');
  calls.length = 0;
  const deadline = Date.now() + 250;   // wide enough for a loaded runner to start the first read in time
  o.onXml = () => { while (Date.now() < deadline + 5) { /* a read that outlasts the budget */ } };
  const r = create.disabledJobsResult(undefined, 'win32', { all: true, names: ['va', 'vb', 'vc'], deadline });
  assert.equal(xmlReads(calls).length, 1, 'one read started in time, and no other after the deadline: ' + xmlReads(calls).join(' '));
  assert.deepEqual([...r.unread].sort(), ['vb', 'vc'], 'the two not reached are said unread');
  assert.deepEqual([...r.jobs], [], 'and vc is not said off from what was remembered');
});

test('kosmos#11927: a named switch whose forced read fails is said unread now, and the poll keeps what it knew', () => {
  const tasks = { 'Kosmos\\agent-ua': { spec: taskFor('ua'), off: true, status: 'Running' } };
  const o = { xmlFails: new Set() };
  const calls = scheduler(tasks, o);
  assert.deepEqual([...create.disabledJobsResult(undefined, 'win32').jobs], ['ua'], 'CONTROL: the poll reads it off');
  o.xmlFails.add('Kosmos\\agent-ua');
  calls.length = 0;
  const r = create.disabledJobsResult(undefined, 'win32', { all: true, names: ['ua'] });
  assert.deepEqual(xmlReads(calls), ['Kosmos\\agent-ua'], 'the all-read did ask');
  assert.deepEqual([[...r.jobs], [...r.unread]], [[], ['ua']], 'failed now: unread in this answer, not off from memory');
  calls.length = 0;
  assert.deepEqual([...create.disabledJobsResult(undefined, 'win32').jobs], ['ua'], 'the next poll still knows it is off');
  assert.deepEqual(xmlReads(calls), [], 'without asking again before its ten minutes');
});

test('kosmos#11927: a named agent with no row in the listing is said unread, never on', () => {
  const calls = scheduler({ 'Kosmos\\agent-ta': { spec: taskFor('ta'), status: 'Running' } });
  const r = create.disabledJobsResult(undefined, 'win32', { all: true, names: ['ta', 'tgone'] });
  assert.deepEqual([[...r.jobs], [...r.unread]], [[], ['tgone']], 'the one not in the folder is unread');
  assert.deepEqual(xmlReads(calls), ['Kosmos\\agent-ta'], 'CONTROL: the one in the folder was read, and is neither off nor unread');
});
