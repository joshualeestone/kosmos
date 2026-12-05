'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9403 review 4: win32job.cachedTaskSpecAsync, the task definition read off the board's thread. An account move
 * re-registers each task (forgetting its definition), and remove.restartSteps asks this first so the sync readers after
 * it (status.readIdentity -> create.recordedRunner -> readJob) find the definition remembered and ask schtasks nothing.
 * Same parse and the same one cache writer as cachedTaskSpec; only a known answer is kept; an answer read across a
 * forget is not kept after it.
 *
 *   node --test engine/win32job.spec-async-9403.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const job = require('./win32job');

test.afterEach(() => { job.setRunner(null); });

/* A task definition with an agent's argument line (win32argv: two leading quoted words, then <name> <cwd>). */
const xmlFor = (name) => '<?xml version="1.0"?><Task><Settings><Enabled>true</Enabled></Settings><Actions><Exec>'
  + '<Command>node.exe</Command><Arguments>"boot.js" "supervisor.js" "' + name + '" "C:\\work"</Arguments></Exec></Actions></Task>';

test('#9403: the async read remembers a known definition, and the sync reader after it asks schtasks nothing', async () => {
  const asked = [];
  job.setRunner((args) => { asked.push(args.join(' ')); return { ok: true, out: xmlFor('specone') }; });
  const a = await job.cachedTaskSpecAsync('specone');
  assert.equal(a.known, true);
  assert.equal(a.registered, true);
  assert.equal(a.spec.name, 'specone');
  assert.equal(a.spec.cwd, 'C:\\work');
  assert.equal(asked.length, 1, 'the async read asked ' + asked.length + ' times');
  assert.match(asked[0], /^\/Query \/TN .*specone.* \/XML$/);
  const s = job.cachedTaskSpec('specone');
  assert.equal(s, a, 'the sync reader did not get the remembered answer');
  assert.equal(asked.length, 1, 'the sync reader asked schtasks again after the async read');
  // A second async read is served from the cache too.
  await job.cachedTaskSpecAsync('specone');
  assert.equal(asked.length, 1);
});

test('#9403: the async read and the sync read parse a definition the same way', async () => {
  job.setRunner(() => ({ ok: true, out: xmlFor('spectwo') }));
  const viaAsync = await job.cachedTaskSpecAsync('spectwo');
  job.setRunner(() => ({ ok: true, out: xmlFor('spectwo') }));   // clears the cache
  const viaSync = job.cachedTaskSpec('spectwo');
  assert.deepEqual(viaAsync, viaSync);
});

test('#9403: an unknown answer is not remembered, so the next read asks again', async () => {
  let asked = 0;
  job.setRunner(() => { asked += 1; return { ok: false, out: 'ERROR: Access is denied.' }; });
  const a = await job.cachedTaskSpecAsync('specthree');
  assert.equal(a.known, false);
  await job.cachedTaskSpecAsync('specthree');
  assert.equal(asked, 2, 'an unknown answer was kept');
  // Control: a definition that does not parse as an agent's is unknown too, and not kept.
  asked = 0;
  job.setRunner(() => { asked += 1; return { ok: true, out: '<Task><Actions><Exec><Command>cmd.exe</Command><Arguments>/c exit 0</Arguments></Exec></Actions></Task>' }; });
  assert.equal((await job.cachedTaskSpecAsync('specthree')).known, false);
  await job.cachedTaskSpecAsync('specthree');
  assert.equal(asked, 2, 'a definition that does not parse was kept');
});

test('#9403: a definition read across a forget (a re-registration) is not remembered after it', async () => {
  let release;
  const held = new Promise((r) => { release = r; });
  let queries = 0;
  job.setRunner((args) => {
    if (args[0] !== '/Query') return { ok: true, out: 'SUCCESS' };   // the forget's own command
    queries += 1;
    return queries === 1 ? held.then(() => ({ ok: true, out: xmlFor('specfour') })) : { ok: true, out: xmlFor('specfour') };
  });
  const inFlight = job.cachedTaskSpecAsync('specfour');
  await new Promise((r) => setImmediate(r));
  job.disable('specfour');   // forgets the definition (forgetTaskSpec), as install does on a move
  release();
  const a = await inFlight;
  assert.equal(a.known, true, 'the answer itself is still returned');
  job.cachedTaskSpec('specfour');
  assert.equal(queries, 2, 'the read from before the forget was remembered: the sync reader after it did not ask');
});

test('#9403: control: without a forget, the same in-flight read IS remembered', async () => {
  let release;
  const held = new Promise((r) => { release = r; });
  let queries = 0;
  job.setRunner((args) => {
    queries += 1;
    return queries === 1 ? held.then(() => ({ ok: true, out: xmlFor('specfive') })) : { ok: true, out: xmlFor('specfive') };
  });
  const inFlight = job.cachedTaskSpecAsync('specfive');
  await new Promise((r) => setImmediate(r));
  release();
  await inFlight;
  job.cachedTaskSpec('specfive');
  assert.equal(queries, 1, 'a read with no forget across it was not remembered');
});

/* A runner whose first /Query /XML for `name` waits for release(); every other call answers at once. */
function heldRunner(name) {
  let release;
  const held = new Promise((r) => { release = r; });
  const state = { queries: 0, release: () => release() };
  job.setRunner((args) => {
    if (args[0] !== '/Query') return { ok: true, out: 'SUCCESS' };
    const mine = args.join(' ').includes(name);
    if (mine) state.queries += 1;
    const out = { ok: true, out: xmlFor(mine ? name : 'other') };
    return mine && state.queries === 1 ? held.then(() => out) : out;
  });
  return state;
}

test('#9403 review 5: ANOTHER agent forgotten during the read does not drop this one', async () => {
  const st = heldRunner('specsix');
  const inFlight = job.cachedTaskSpecAsync('specsix');
  await new Promise((r) => setImmediate(r));
  job.disable('someoneelse');   // forgets someoneelse's definition only
  st.release();
  await inFlight;
  job.cachedTaskSpec('specsix');
  assert.equal(st.queries, 1, 'another agent\'s forget dropped this read: the sync reader asked again');
});

test('#9403 review 5: a runner swap during the read drops it (the whole cache was cleared)', async () => {
  let release;
  const held = new Promise((r) => { release = r; });
  job.setRunner(() => held.then(() => ({ ok: true, out: xmlFor('specseven') })));
  const inFlight = job.cachedTaskSpecAsync('specseven');
  await new Promise((r) => setImmediate(r));
  let asked = 0;
  job.setRunner(() => { asked += 1; return { ok: true, out: xmlFor('specseven') }; });
  release();
  await inFlight;
  job.cachedTaskSpec('specseven');
  assert.equal(asked, 1, 'a read from before the runner swap was remembered');
});

test('#9403 review 5: an answer a sync read stored while the async one was in flight is the one kept', async () => {
  const st = heldRunner('speceight');
  const inFlight = job.cachedTaskSpecAsync('speceight');
  await new Promise((r) => setImmediate(r));
  const viaSync = job.cachedTaskSpec('speceight');   // the second /Query, answered at once, and stored
  st.release();
  const viaAsync = await inFlight;
  assert.equal(viaAsync, viaSync, 'the async read did not hand back the answer already stored');
  assert.equal(job.cachedTaskSpec('speceight'), viaSync);
});
