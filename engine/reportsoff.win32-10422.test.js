'use strict';
require('../test-support/tmpscope');   // this process's temp folders, removed when it exits
/**
 * kosmos#10422 slice 2: a Windows Claude card whose current run has had no report recorded carries reportsOff, so the
 * page can say the board is reading it from the screen. The current run is the newest token minted for the agent.
 *   node --test engine/reportsoff.win32-10422.test.js
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-reportsoff-'));
process.env.AGENT_WORKFORCE_LAUNCH = path.join(process.env.AGENT_WORKFORCE_DATA, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs

const test = require('node:test');
const assert = require('node:assert/strict');
const sendertoken = require('./sendertoken');
const status = require('./status');

const MIN = 60 * 1000;
let n = 0;
/* A fresh agent name with one minted token; returns its name and the mint's { instance, ms }. */
function launched() {
  const name = 'zz-reportsoff-' + (++n);
  const m = sendertoken.mint(name);
  assert.ok(m && m.ok, 'premise: the mint worked: ' + JSON.stringify(m));
  const launch = sendertoken.newestMint(name);
  assert.ok(launch && launch.instance === m.instance && Number.isFinite(launch.ms), 'premise: newestMint names the mint');
  return { name, launch, instance: m.instance };
}
const report = (ms, instance) => ({ found: true, state: 'idle', at: new Date(ms).toISOString(), instance: instance === undefined ? null : instance });

test('kosmos#10422: a run with no report recorded is marked, once its startup has had its time', () => {
  const { name, launch } = launched();
  assert.deepEqual(status.reportsOffFields(name, { found: false }, launch.ms + 2 * MIN), { reportsOff: true });
});

test('kosmos#10422: a run younger than the grace is not marked (its startup report is still on its way)', () => {
  const { name, launch } = launched();
  assert.deepEqual(status.reportsOffFields(name, { found: false }, launch.ms + 10 * 1000), {});
});

test('kosmos#10422 CONTROL: a report recorded after this run started clears the mark', () => {
  const { name, launch, instance } = launched();
  assert.deepEqual(status.reportsOffFields(name, report(launch.ms + 1000, instance), launch.ms + 2 * MIN), {});
  // A report with no instance (written before the field existed) counts by its time.
  assert.deepEqual(status.reportsOffFields(name, report(launch.ms + 1000), launch.ms + 2 * MIN), {});
});

test('kosmos#10422: a report from before this run, or naming another run, does not count', () => {
  const { name, launch, instance } = launched();
  assert.deepEqual(status.reportsOffFields(name, report(launch.ms - 10 * MIN, instance), launch.ms + 2 * MIN), { reportsOff: true });
  assert.deepEqual(status.reportsOffFields(name, report(launch.ms + 1000, 'an-older-run'), launch.ms + 2 * MIN), { reportsOff: true });
});

test('kosmos#10422: a report a few seconds before the mint counts (two clocks on one machine)', () => {
  const { name, launch, instance } = launched();
  assert.deepEqual(status.reportsOffFields(name, report(launch.ms - 3000, instance), launch.ms + 2 * MIN), {});
});

test('kosmos#10422: an agent with no token held is never marked', () => {
  assert.equal(sendertoken.newestMint('zz-reportsoff-none'), null);
  assert.deepEqual(status.reportsOffFields('zz-reportsoff-none', { found: false }, Date.now() + 10 * MIN), {});
});

test('kosmos#10422: the newest of several tokens is the current run', () => {
  const { name } = launched();
  const second = sendertoken.mint(name);
  assert.ok(second && second.ok);
  const launch = sendertoken.newestMint(name);
  assert.equal(launch.instance, second.instance);
});

test('kosmos#10422: the card carries it only for a Windows Claude agent of ours (source pin: the card needs a whole board)', () => {
  const src = fs.readFileSync(path.join(__dirname, 'status.js'), 'utf8');
  assert.match(src, /\.\.\.\(\(isNamedOurs\(pane\) && require\('\.\/win32roster'\)\.isWin32Pane\(pane\) && cardRunnerOf\(pane\) === 'claude'\) \? reportsOffFields\(pane\.name, reportNow, now\) : \{\}\),/);
});

/* END TO END through snapshot(), with the Windows roster and capture the #5949 tests use. The mint is moved back in the
   sandbox's token file, since snapshot() reads the real clock and a fresh mint is inside the grace. */
test('kosmos#10422 END TO END: a Windows Claude card carries reportsOff until a report from its run is recorded', () => {
  const win32roster = require('./win32roster');
  const win32capture = require('./win32capture');
  const selfreport = require('./selfreport');
  const store = require('./store');
  const name = 'zz-reportsoff-e2e';
  const m = sendertoken.mint(name);
  assert.ok(m && m.ok);
  const dir = path.join(store.ROOT, 'sendertokens');
  const files = fs.readdirSync(dir).filter((f) => fs.readFileSync(path.join(dir, f), 'utf8').includes(m.instance));
  assert.equal(files.length, 1, 'premise: one token file holds this mint');
  const file = path.join(dir, files[0]);
  const kept = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const t of kept.tokens) if (t.instance === m.instance) t.mintedAt = new Date(Date.now() - 5 * MIN).toISOString();
  fs.writeFileSync(file, JSON.stringify(kept));
  const RECORD = { 'sid-e': { name, runner: 'claude' }, 'sid-g': { name: 'zz-reportsoff-gem', runner: 'gemini' } };
  const rec = { read: () => RECORD };
  const live = (sessionId) => ({ pid: 1, cwd: '/w', kind: 'interactive', startedAt: 1, sessionId, name: 'cwd-' + sessionId, status: 'idle' });
  const agents = [live('sid-e'), live('sid-g')];
  sendertoken.mint('zz-reportsoff-gem');
  status.setPaneSource(win32roster.make({ run: () => agents, record: rec }));
  status.setPaneCapture(win32capture.make({ run: () => agents, record: rec, log: () => {} }));
  try {
    const card = () => status.snapshot().agents.find((x) => x.sessionName === name);
    assert.ok(card(), 'premise: the Windows agent has a card');
    assert.equal(card().reportsOff, true, 'no report from this run, and the card did not say so');
    assert.equal('reportsOff' in status.snapshot().agents.find((x) => x.sessionName === 'zz-reportsoff-gem'), false, 'a Gemini card was marked');
    const r = selfreport.record(name, { state: 'idle', auto: true, instance: m.instance });
    assert.ok(r && r.ok !== false, 'premise: the report was recorded: ' + JSON.stringify(r));
    assert.equal('reportsOff' in card(), false, 'a report from this run did not clear it');
  } finally {
    status.setPaneSource(null);
    status.setPaneCapture(null);
  }
});
