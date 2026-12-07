'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9486 slice 16: GET /api/status's two launchd fleet probes (switched off, running) are asked off the board's
   thread on a Mac (create.launchProbesForStatus), one read shared by the requests that arrive while it runs, waited
   for at most a bound. Each answer keeps its probe's contract: could-not-look is { ok:false } for switched off, an
   empty set for running. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

process.env.AGENT_WORKFORCE_DRY_RUN = '1';
if (typeof process.getuid !== 'function') process.getuid = () => 501;
const create = require('./create');

const LIST = 'PID\tStatus\tLabel\n123\t0\tcom.kosmos.agent.ava\n-\t0\tcom.kosmos.agent.bo\n456\t0\tcom.other.thing\n';
const DISABLED = 'disabled services = {\n\t"com.kosmos.agent.bo" => disabled\n\t"com.kosmos.agent.ava" => enabled\n}\n';

function withRunner(fn, body) {
  create.setProbePlatformForTests('darwin');
  create.setRunner(fn);
  return Promise.resolve().then(body).finally(() => { create.setRunner(null); create.setProbePlatformForTests(null); });
}

test('kosmos#9486 slice 16: the route probes read the same names the synchronous probes read', () => withRunner((file, args) => {
  if (args[0] === 'list') return { ok: true, stdout: LIST };
  if (args[0] === 'print-disabled') return { ok: true, stdout: DISABLED };
  return { ok: true, stdout: '' };
}, async () => {
  const got = await create.launchProbesForStatus();
  assert.ok(got, 'nothing was read on a Mac');
  assert.deepEqual([...got.running], ['ava']);
  assert.equal(got.disabled.ok, true);
  assert.deepEqual([...got.disabled.jobs], ['bo']);
  // CONTROL: the synchronous probes, on the same answers, say the same thing.
  assert.deepEqual([...create.runningJobs()], [...got.running]);
  assert.deepEqual([...create.disabledJobs()], [...got.disabled.jobs]);
}));

test('kosmos#9486 slice 16: a failed probe keeps its contract (switched off: could not look; running: none)', () => withRunner((file, args) => {
  if (args[0] === 'print-disabled') throw Object.assign(new Error('launchctl failed'), { status: 1 });
  if (args[0] === 'list') return { ok: false, stdout: '', liveExecutionRefused: true };
  return { ok: true, stdout: '' };
}, async () => {
  const got = await create.launchProbesForStatus();
  assert.deepEqual(got.disabled, { ok: false }, 'a failed print-disabled read as "nothing switched off"');
  assert.equal(got.running.size, 0);
  // CONTROL: the synchronous probe says could-not-look the same way.
  assert.deepEqual(create.disabledJobsResult(), { ok: false });
}));

test('kosmos#9486 slice 16: requests that arrive while a read runs share it; a slow launchd holds the route at most the bound', { timeout: 5000 }, () => {
  const held = [];
  return withRunner((file, args) => new Promise((resolve) => { held.push({ args, resolve }); }), async () => {
    const began = Date.now();
    const [a, b] = await Promise.all([create.launchProbesForStatus(150), create.launchProbesForStatus(150)]);
    assert.ok(Date.now() - began < 1000, 'the route waited past its bound');
    // Review 1: past the bound, could-not-look (never null, which sent the route to the blocking probes).
    for (const got of [a, b]) {
      assert.ok(got, 'a read that outlived the bound sent the route to the synchronous probes');
      assert.deepEqual(got.disabled, { ok: false }, 'past the bound, switched off did not read as could-not-look');
      assert.equal(got.running.size, 0);
    }
    assert.equal(held.length, 2, `two requests asked launchd ${held.length} times, not once for each question`);
    // The read lands later; the next request starts a new one (nothing is kept past a read).
    for (const h of held) h.resolve({ ok: true, stdout: h.args[0] === 'list' ? LIST : DISABLED });
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
    const next = create.launchProbesForStatus(1000);
    await new Promise((r) => setImmediate(r));
    assert.equal(held.length, 4, 'a request after the read landed did not ask launchd again');
    for (const h of held.slice(2)) h.resolve({ ok: true, stdout: h.args[0] === 'list' ? LIST : DISABLED });
    const got = await next;
    assert.deepEqual([...got.running], ['ava'], 'CONTROL: the later read is read');
  });
});

test('kosmos#9486 slice 16: off a Mac nothing is read here, so the route asks the synchronous probes as before', async () => {
  let asked = 0;
  create.setProbePlatformForTests('linux');
  create.setRunner(() => { asked += 1; return { ok: true, stdout: '' }; });
  try {
    assert.equal(await create.launchProbesForStatus(), null);
    assert.equal(asked, 0);
  } finally { create.setRunner(null); create.setProbePlatformForTests(null); }
});

test('kosmos#9486 slice 16: the status route reads the probes off the thread right after its gather, and the offline rows use them', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const at = src.indexOf('async function buildStatusBody(');
  const gather = src.indexOf('await snapshotUnheld(', at);
  const probe = src.indexOf('launchProbes = await create.launchProbesForStatus(undefined, { fresh: after });', at);
  const off = src.indexOf('const switchedOff = launchProbes ? (launchProbes.disabled.ok ? launchProbes.disabled.jobs : new Set()) : create.disabledJobs();', at);
  const run = src.indexOf('const runningNow = launchProbes ? launchProbes.running : create.runningJobs();', at);
  assert.ok(at > 0 && gather > at, 'CONTROL: buildStatusBody or its gather moved');
  assert.ok(probe > gather, 'the probes are not read after the gather');
  assert.doesNotMatch(src.slice(gather, probe).split('\n').slice(1).join('\n'), /^\s*(const|if|for)\b/m, 'the build reads something between the gather and the probes');
  assert.ok(off > probe && run > off, 'the offline rows do not use the probes read off the thread');
});

test('kosmos#9486 slice 16 review 1: a fresh request never joins a read begun before it; later requests share the fresh one', { timeout: 5000 }, () => {
  const held = [];
  return withRunner((file, args) => new Promise((resolve) => { held.push({ args, resolve }); }), async () => {
    const old = create.launchProbesForStatus(2000);
    await new Promise((r) => setImmediate(r));
    assert.equal(held.length, 2, 'premise: the first read asked both questions');
    const fresh = create.launchProbesForStatus(2000, { fresh: true });
    await new Promise((r) => setImmediate(r));
    assert.equal(held.length, 4, 'a fresh request joined a read begun before it');
    const later = create.launchProbesForStatus(2000);
    await new Promise((r) => setImmediate(r));
    assert.equal(held.length, 4, 'CONTROL: a later plain request did not share the fresh read');
    const before = { list: '-\t0\tcom.kosmos.agent.ava\n', dis: DISABLED };   // the old read: ava not running
    for (const h of held.slice(0, 2)) h.resolve({ ok: true, stdout: h.args[0] === 'list' ? before.list : before.dis });
    for (const h of held.slice(2)) h.resolve({ ok: true, stdout: h.args[0] === 'list' ? LIST : DISABLED });
    assert.equal((await old).running.size, 0);
    assert.deepEqual([...(await fresh).running], ['ava'], 'the fresh request was served the older read');
    assert.deepEqual([...(await later).running], ['ava']);
  });
});

test('kosmos#9486 slice 16: a question whose arguments cannot be built costs that probe only (no process.getuid, as on Windows)', () => {
  const had = Object.getOwnPropertyDescriptor(process, 'getuid');
  return withRunner((file, args) => {
    if (args[0] === 'list') return { ok: true, stdout: LIST };
    return { ok: true, stdout: DISABLED };
  }, async () => {
    Object.defineProperty(process, 'getuid', { value: undefined, configurable: true, writable: true });
    try {
      const got = await create.launchProbesForStatus(undefined, { fresh: true });
      assert.deepEqual([...got.running], ['ava'], 'launchctl list was lost with print-disabled');
      assert.deepEqual(got.disabled, { ok: false });
      // CONTROL: the synchronous probes on the same machine answer the same way.
      assert.deepEqual([...create.runningJobs()], ['ava']);
      assert.deepEqual(create.disabledJobsResult(), { ok: false });
    } finally { Object.defineProperty(process, 'getuid', had); }
  });
});
