'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9403: win32job's async reads (runAsync, presenceAsync, statusAsync) keep the rules of their sync twins:
 * a test process (or a board a test spawns) never spawns schtasks, the memo keeps only a known answer, and an answer
 * read across a forget is not stored after it. engine/create.win32-job-read.test.js pins the same for the sync side.
 *
 *   node --test engine/win32job.async-9403.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const path = require('node:path');
const job = require('./win32job');

test.afterEach(() => { job.setRunner(null); job.setPresenceTtl(null); });

test('#9403: the async read never spawns schtasks from a test process that installed no runner', async () => {
  job.setRunner(null);
  let spawned = 0;
  const realExec = cp.execFile;
  cp.execFile = (...a) => { spawned += 1; const cb = a[a.length - 1]; if (typeof cb === 'function') setImmediate(() => cb(Object.assign(new Error('stubbed'), { code: 1 }), '', 'ERROR: stubbed')); return { on() {} }; };
  try {
    const p = await job.presenceAsync('guard-probe');
    assert.equal(spawned, 0, 'a test process reached execFile for schtasks');
    assert.equal(p.known, false, 'a refused look must not read as an answer');
    assert.equal(p.because, job.REFUSED_IN_TEST);
  } finally { cp.execFile = realExec; }
});

test('#9403: a board a test spawns never spawns schtasks through the async read either', () => {
  const script = [
    "const cp = require('node:child_process');",
    'let spawned = 0;',
    "cp.execFile = (...a) => { spawned += 1; const cb = a[a.length - 1]; if (typeof cb === 'function') setImmediate(() => cb(Object.assign(new Error('stubbed'), { code: 1 }), '', 'ERROR: stubbed')); return { on() {} }; };",
    'const job = require(' + JSON.stringify(path.join(__dirname, 'win32job.js')) + ');',
    "job.presenceAsync('guard-child').then((p) => process.stdout.write(JSON.stringify({ spawned, testFlag: process.execArgv.some((a) => a.startsWith('--test')), because: p.because })));",
  ].join('\n');
  const out = JSON.parse(cp.execFileSync(process.execPath, ['-e', script], { encoding: 'utf8', env: { ...process.env } }));
  assert.equal(out.testFlag, false, 'control: the child must look like a spawned board, not a test process');
  assert.equal(out.spawned, 0, 'a board spawned by a test reached execFile for schtasks');
  assert.equal(out.because, job.REFUSED_IN_TEST);
});

test('#9403: the async memo keeps a known answer and asks again after an unknown one', async () => {
  let asked = 0; let answer = { ok: false, out: 'ERROR: Access is denied.' };
  job.setRunner((args) => { if (args[0] === '/Query') asked += 1; return answer; });
  job.setPresenceTtl(60000);
  const a1 = await job.presenceAsync('memo9403');
  assert.equal(a1.known, false);
  await job.presenceAsync('memo9403');
  assert.equal(asked, 2, 'an unknown answer was kept: the second look did not ask');
  answer = { ok: true, out: 'Status: Ready' };
  const k1 = await job.presenceAsync('memo9403');
  assert.equal(k1.registered, true);
  const k2 = await job.presenceAsync('memo9403');
  assert.equal(k2.registered, true);
  assert.equal(asked, 3, 'a known answer was not served from the memo');
  // The sync and async sides share one memo: the sync look is served the async answer too.
  assert.equal(job.presence('memo9403').registered, true);
  assert.equal(asked, 3);
});

test('#9403: an answer read across a forget is not stored after it', async () => {
  /* ONE runner, installed before the read and never swapped: setRunner moves the generation too, so a swap mid-test
     would protect the read by itself and the test could not see forgetReads (review 3). runAsync calls the runner on
     a later microtask, so the /Query lands after job.end's forget below. */
  let asked = 0;
  job.setRunner((args) => { if (args[0] === '/Query') asked += 1; return { ok: true, out: 'Status: Ready' }; });
  job.setPresenceTtl(60000);
  const pending = job.presenceAsync('fly9403');
  job.end('fly9403');   // run(['/End', ...]): forgetReads(), while the /Query above is still in flight
  await pending;
  await job.presenceAsync('fly9403');
  assert.equal(asked, 2, 'the answer read before the forget was stored after it and served');
});

test('#9403: presenceAsync never calls the runner before it returns (it is off the board thread from the first look)', async () => {
  let asked = 0;
  job.setRunner(() => { asked += 1; return { ok: true, out: 'Status: Ready' }; });
  const pending = job.presenceAsync('sync9403');
  assert.equal(asked, 0, 'presenceAsync ran the /Query before returning: a synchronous read');
  const p = await pending;
  assert.equal(asked, 1);
  assert.equal(p.registered, true);
});

test('#9403: statusAsync never calls the runner before it returns either (the lookup the async restart awaits)', async () => {
  let asked = 0;
  job.setRunner(() => { asked += 1; return { ok: true, out: 'Status: Ready' }; });
  const pending = job.statusAsync('stat9403');
  assert.equal(asked, 0, 'statusAsync ran the /Query before returning: a synchronous read');
  assert.deepEqual(await pending, { registered: true, enabled: true });
  assert.equal(asked, 1);
});

test('#9403: an async read does not overwrite a newer answer a sync look stored while it was in flight', async () => {
  let n = 0;
  job.setRunner(() => { n += 1; return n === 1 ? { ok: true, out: 'Status: Ready' } : { ok: true, out: 'Status: Disabled' }; });
  job.setPresenceTtl(60000);
  const pending = job.presenceAsync('newer9403');   // its /Query runs on a later microtask: the second answer
  const sync = job.presence('newer9403');          // runs now: the first answer, stored first
  assert.equal(sync.enabled, true);
  const late = await pending;
  assert.equal(late.enabled, false, 'control: the async read did get the other answer');
  assert.equal(job.presence('newer9403').enabled, true, 'the async read (started before the sync look) overwrote the sync answer');
});

test('#9403: a read in flight across setPresenceTtl is not stored after it (the seam reset moves the generation)', async () => {
  let asked = 0;
  job.setRunner((args) => { if (args[0] === '/Query') asked += 1; return { ok: true, out: 'Status: Ready' }; });
  job.setPresenceTtl(60000);
  const pending = job.presenceAsync('ttl9403');
  job.setPresenceTtl(60000);   // a seam reset while the /Query is in flight
  await pending;
  await job.presenceAsync('ttl9403');
  assert.equal(asked, 2, 'the read across the reset was stored after it and served');
});

test('#9403: of two overlapping async reads, the one that started later is the one kept, whichever answers first', async () => {
  /* The runner answers late, as a real schtasks does, so the reads overlap. Start is compared with start: a guard that
     compared the other answer's STORE time with this read's start dropped the later read when the earlier one answered
     first (the second order below). */
  const later = (ms, out) => new Promise((r) => setTimeout(() => r({ ok: true, out }), ms));
  for (const [aMs, bMs, name] of [[40, 5, 'twoA9403'], [5, 40, 'twoB9403']]) {
    let n = 0;
    job.setRunner(() => { n += 1; return n === 1 ? later(aMs, 'Status: Ready') : later(bMs, 'Status: Disabled'); });
    job.setPresenceTtl(60000);
    const a = job.presenceAsync(name);
    await new Promise((r) => setTimeout(r, 2));   // B starts measurably later than A, while A is in flight
    const b = job.presenceAsync(name);
    assert.equal((await a).enabled, true, 'control: A got the first answer');
    assert.equal((await b).enabled, false, 'control: B got the second answer');
    assert.equal(n, 2, 'control: the two reads overlapped (each asked)');
    assert.equal(job.presence(name).enabled, false, `A answering after ${aMs} ms and B after ${bMs} ms: the earlier-started read was kept`);
  }
});

test('#9403: a read in flight across setRunner is not stored after it (that seam reset moves the generation too)', async () => {
  let asked = 0;
  const runner = (args) => { if (args[0] === '/Query') asked += 1; return { ok: true, out: 'Status: Ready' }; };
  job.setRunner(runner);
  job.setPresenceTtl(60000);
  const pending = job.presenceAsync('runr9403');   // runAsync took the runner of its call
  job.setRunner(runner);                           // the same runner again (the TTL override stays): the generation moves
  await pending;
  await job.presenceAsync('runr9403');
  assert.equal(asked, 2);
});
