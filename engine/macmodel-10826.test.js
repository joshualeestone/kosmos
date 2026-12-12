'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10826 item 1 (Splinter, 2026-12-11: options (b) and (c)): the board sends this computer's MODEL identifier
 * (hw.model, such as "Mac16,11") in its rollup, only under accepted words that name "the model of this computer", and never
 * the computer's own name.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'macmodel-10826-'));
process.on('exit', () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_HOME = path.join(SANDBOX, 'home');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
const mm = require('./macmodel');
const r = require('./orgrollup');
const oe = require('./orgenroll');

test('#10826 macModel: reads hw.model by absolute path, and nothing else', async () => {
  const calls = [];
  const run = (file, args, opts) => { calls.push({ file, args, opts }); return 'Mac16,11\n'; };
  assert.equal(await mm.macModel({ platform: 'darwin', run }), 'Mac16,11');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].file, '/usr/sbin/sysctl');
  assert.deepEqual(calls[0].args, ['-n', 'hw.model'], 'something other than the model identifier was read');
  assert.ok(calls[0].opts.timeout > 0, 'the read has no timeout');
});

test('#10826 macModel: null off macOS (the read is not even tried), on a failed read, and for anything not a model identifier', async () => {
  let ran = 0;
  const run = () => { ran++; return 'Mac16,11'; };
  for (const platform of ['win32', 'linux']) assert.equal(await mm.macModel({ platform, run }), null, platform);
  assert.equal(ran, 0, 'the read ran off macOS');
  assert.equal(await mm.macModel({ platform: 'darwin', run: () => { throw new Error('ETIMEDOUT'); } }), null);
  assert.equal(await mm.macModel({ platform: 'darwin', run: () => Promise.reject(new Error('ETIMEDOUT')) }), null);
  // A computer's own name, a path, a long string, an empty answer: none is a model identifier.
  for (const bad of ['', 'Jo\'s Mac mini', 'Mac16,11 extra', '/Users/jo', 'Mac16', 'a'.repeat(40) + '1,1', 'Mac16,11,2', 'MacBook Pro', 'Josh1,2', 'mac16,11', 'iPhone15,2']) {
    assert.equal(await mm.macModel({ platform: 'darwin', run: () => bad }), null, JSON.stringify(bad));
  }
  // CONTROL: the shapes Macs really report pass.
  for (const ok of ['Mac16,11', 'Macmini9,1', 'MacBookPro18,3', 'MacBookAir10,1', 'MacBook10,1', 'iMac21,1', 'MacPro7,1', 'iMacPro1,1', 'VirtualMac2,1']) {
    assert.equal(await mm.macModel({ platform: 'darwin', run: () => ok + '\n' }), ok, ok);
  }
});

test('#10826 the consent phrase: the proposed company line names the model; the agents lines (company and family) do not', () => {
  // The line put to Josh on the card (issuecomment-7639308500); the coordinator serves it and reads the same phrase.
  const LINE = 'the model of this computer, such as Mac mini or MacBook Pro, shown beside its Kosmos+ address, never the name you gave this computer';
  assert.equal(oe.NAMES_MODEL.test(LINE), true);
  // The agents line names the AI model each agent uses: that is not consent to send the computer's model.
  assert.equal(oe.NAMES_MODEL.test('agent names exactly as you typed them, the AI provider and model each uses, and once a day whether each is working, waiting or stopped'), false);
  assert.equal(oe.NAMES_MODEL.test('the names of the agents on this computer exactly as they were typed, the AI provider and model each uses'), false);
  // "the" is part of the phrase: a line about an AI model of this computer's agents is not it.
  assert.equal(oe.NAMES_MODEL.test('the AI model of this computer\'s agents'), false);
  // Only a line that starts with the phrase: a mention in passing, or a negation, is not consent.
  assert.equal(oe.NAMES_MODEL.test('agent names, but never the model of this computer'), false);
  assert.equal(oe.NAMES_MODEL.test('not the model of this computer'), false);
  // A possessive is about something of the computer's, not its model.
  assert.equal(oe.NAMES_MODEL.test('The model of this computer\'s agents'), false);
  assert.equal(oe.NAMES_MODEL.test('the model of this computer\u2019s AI'), false);
  assert.equal(oe.NAMES_MODEL.test('the model of this computers'), false);
  assert.equal(oe.NAMES_MODEL.test('The model of this computer.'), true);
  // It must not be read as consent to usage reports either.
  assert.equal(oe.NAMES_USAGE.test(LINE), false, 'the model line would be read as consent to usage');
});

/* A coordinator that enrolls this world, answers status and takes rollups (as orgrollup-5532.test.js's). */
function coordinator() {
  const sent = [];
  let w = null;
  return {
    sent,
    macRequest: async (m, route, body) => {
      sent.push({ route, body });
      if (route === oe.ROUTES.enroll) { w = body.world; return { ok: true, data: { ok: true, org: { id: 'o', name: 'Acme', slug: 'acme' }, role: 'member', enrolled: { computer: 'c', world: w, thisComputer: true } } }; }
      if (route === oe.ROUTES.status) return { ok: true, data: { member: true, org: { id: 'o', name: 'Acme', slug: 'acme' }, role: 'member', enrolled: { computer: 'c', world: w, thisComputer: true } } };
      if (route === r.ROUTE) return { ok: true, data: { ok: true } };
      return { ok: false, because: 'unexpected ' + route };
    },
  };
}
const HASH = 'cd'.repeat(32);
function accept(root, reports) {
  const f = path.join(root, oe.ENROLLMENT_FILE);
  const rec = JSON.parse(fs.readFileSync(f, 'utf8'));
  rec.consentHash = HASH;
  fs.writeFileSync(f, JSON.stringify(rec));
  fs.writeFileSync(path.join(root, oe.CONSENT_FILE), JSON.stringify({ order: [HASH], byHash: { [HASH]: { reports, usageConsented: false } } }));
}
// No agents and no projects: this file is about the model field only.
const sources = () => ({
  snapshot: () => ({ counts: { unreadableLines: 0 }, agents: [] }),
  survey: () => ({ ok: true, agents: [] }),
  removed: () => [],
  projects: () => [],
  usageByDay: async () => ({}),
  lastActiveOf: () => null,
  providerOf: () => 'anthropic',
  recordedRunner: () => 'claude',
});
const AGENTS_LINE = 'agent names exactly as you typed them, the AI provider and model each uses, and once a day whether each is working, waiting or stopped';
const MODEL_LINE = 'the model of this computer, such as Mac mini or MacBook Pro, shown beside its Kosmos+ address, never the name you gave this computer';

async function sendOnce(t, reports, macModel) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'macmodel-10826-w-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const c = coordinator();
  await oe.enroll('ACME-JOIN-1234', true, { root, remote: c });
  accept(root, reports);
  let reads = 0;
  const res = await r.tick({ root, remote: c, sources: sources(), now: Date.UTC(2026, 11, 11, 12), macModel: () => { reads++; return macModel; } });
  const rollups = c.sent.filter((x) => x.route === r.ROUTE);
  return { res, rollups, reads };
}

test('#10826 rollup: the model goes only under words that name it', async (t) => {
  const named = await sendOnce(t, [AGENTS_LINE, MODEL_LINE], 'Mac16,11');
  assert.equal(named.res.sent, true, JSON.stringify(named.res));
  assert.equal(named.rollups.length, 1);
  assert.equal(named.rollups[0].body.computerModel, 'Mac16,11', 'the daily rollup did not carry the model under words naming it');
  // A line mentioning the phrase in passing, or negating it, does not turn it on through acceptedConsent either.
  const passing = await sendOnce(t, [AGENTS_LINE, 'agent names, but never the model of this computer'], 'Mac16,11');
  assert.equal(passing.reads, 0, 'a negated mention read the model');
  assert.equal('computerModel' in passing.rollups[0].body, false);
  // Without the line, the model is not even read, and the body has no model field.
  const unnamed = await sendOnce(t, [AGENTS_LINE], 'Mac16,11');
  assert.equal(unnamed.res.sent, true, JSON.stringify(unnamed.res));
  assert.equal('computerModel' in unnamed.rollups[0].body, false, 'the model was sent under words that do not name it');
  assert.equal(unnamed.reads, 0, 'the model was read under words that do not name it');
});

test('#10826 rollup: no model read (off macOS, a failed read) leaves the field out, and the report still goes', async (t) => {
  const none = await sendOnce(t, [AGENTS_LINE, MODEL_LINE], null);
  assert.equal(none.res.sent, true);
  assert.equal('computerModel' in none.rollups[0].body, false);
});

test('#10826 build: only a model identifier is ever put in the body', () => {
  const w = 'a'.repeat(32);
  assert.equal(r.build({ world: w, computerModel: 'Mac16,11' }).computerModel, 'Mac16,11');
  for (const bad of ['Jo\'s MacBook Pro', 'Mac16,11 /Users/jo', '', 42, null]) {
    assert.equal('computerModel' in r.build({ world: w, computerModel: bad }), false, JSON.stringify(bad));
  }
  assert.equal('computerModel' in r.build({ world: w }), false, 'a body with no model read carried the field');
  // An agent's AI model is a different field: it is kept as it was beside the computer's.
  const both = r.build({ world: w, computerModel: 'Mac16,11', agents: [{ name: 'A', model: 'claude-opus-5-5', state: 'idle' }] });
  assert.equal(both.computerModel, 'Mac16,11');
  assert.equal(both.agents.length, 1, 'CONTROL: the agent is in the body');
  assert.equal(both.agents[0].model, 'claude-opus-5-5');
});

test('#10826 the model is not part of the change signature (a model alone never makes a change send)', () => {
  const w = 'a'.repeat(32);
  const a = r.build({ world: w, reason: 'change' });
  const b = r.build({ world: w, reason: 'change', computerModel: 'Mac16,11' });
  assert.equal(r.signature(a), r.signature(b));
});

test('#10826 macModel: a good read is kept; a failed one is retried only after RETRY_MS', async (t) => {
  mm.resetModelForTests();
  t.after(() => mm.resetModelForTests());
  let calls = 0;
  const failing = async () => { calls++; throw new Error('ETIMEDOUT'); };
  const T0 = 1_000_000;
  assert.equal(await mm.macModel({ platform: 'darwin', exec: failing, now: T0 }), null);
  assert.equal(await mm.macModel({ platform: 'darwin', exec: failing, now: T0 + mm.RETRY_MS - 1 }), null);
  assert.equal(calls, 1, 'a failed read was retried before RETRY_MS');
  let good = 0;
  const working = async () => { good++; return 'Mac16,11\n'; };
  assert.equal(await mm.macModel({ platform: 'darwin', exec: working, now: T0 + mm.RETRY_MS }), 'Mac16,11', 'a failed read was never retried');
  assert.equal(await mm.macModel({ platform: 'darwin', exec: working, now: T0 + 2 * mm.RETRY_MS }), 'Mac16,11');
  assert.equal(good, 1, 'a good read was not kept');
});

test('#10826 rollup: a model read that throws leaves the field out and the report still goes', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'macmodel-10826-w-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const c = coordinator();
  await oe.enroll('ACME-JOIN-1234', true, { root, remote: c });
  accept(root, [AGENTS_LINE, MODEL_LINE]);
  const res = await r.tick({ root, remote: c, sources: sources(), now: Date.UTC(2026, 11, 11, 12), macModel: async () => { throw new Error('boom'); } });
  assert.equal(res.sent, true, JSON.stringify(res));
  assert.equal('computerModel' in c.sent.filter((x) => x.route === r.ROUTE)[0].body, false);
});

test('#10826 rollup: nothing due, nothing read', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'macmodel-10826-w-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const c = coordinator();
  await oe.enroll('ACME-JOIN-1234', true, { root, remote: c });
  accept(root, [AGENTS_LINE, MODEL_LINE]);
  let reads = 0;
  const macModel = async () => { reads++; return 'Mac16,11'; };
  const T = Date.UTC(2026, 11, 11, 12);
  assert.equal((await r.tick({ root, remote: c, sources: sources(), now: T, macModel })).sent, true);
  assert.equal(reads, 1);
  const again = await r.tick({ root, remote: c, sources: sources(), now: T + 60e3, macModel });
  assert.equal(again.sent, false, JSON.stringify(again));
  assert.equal(reads, 1, 'the model was read on a tick that sent nothing');
});

test('#10826 the other Kosmoses on the computer never send the model, even if a stray one reaches their body', async (t) => {
  const sent = [];
  const c = {
    o: { otherWorlds: () => [{ id: 'beta', env: { K: 'beta' } }],
      gatherIn: async () => ({ world: 'b'.repeat(32), enrolled: false, gathered: { agents: [], projects: [], lastActive: null, partial: false, computerModel: 'Mac16,11' } }) },
    oe: { mayReport: () => true, readEnrollment: () => ({ world: 'a'.repeat(32), consentHash: 'h' }) },
    eo: {}, rec: { world: 'a'.repeat(32), consentHash: 'h' }, accepted: { everyKosmosConsented: true, usageConsented: false, modelConsented: true },
    pf: { fields: {} }, root: (() => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'macmodel-10826-o-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; })(), now: Date.UTC(2026, 11, 11, 12), reason: 'daily', prev: {},
    remote: { macRequest: async (m, route, body) => { sent.push(body); return { ok: true, data: { ok: true } }; } },
  };
  await r.sendOthers(c);
  assert.equal(sent.length, 1, 'CONTROL: the other Kosmos was sent');
  assert.equal('computerModel' in sent[0], false, 'another Kosmos\'s rollup carried the computer\'s model');
});

test('#10826 macModel: the real read on this Mac answers a model identifier (macOS only)', { skip: process.platform !== 'darwin' }, async (t) => {
  mm.resetModelForTests();
  t.after(() => mm.resetModelForTests());
  // The raw read itself, so a broken wrapper cannot pass as "not an Apple identifier".
  const raw = require('node:child_process').execFileSync('/usr/sbin/sysctl', ['-n', 'hw.model'], { encoding: 'utf8' }).trim();
  assert.ok(raw.length > 0, 'sysctl hw.model answered nothing');
  const v = await mm.macModel();
  // On Apple hardware it is the identifier; a virtual machine from another vendor ("VMware7,1") is left out.
  if (mm.MODEL_SHAPE.test(raw)) assert.equal(v, raw);
  else { t.diagnostic('not an Apple model identifier here: ' + raw); assert.equal(v, null); }
});

test('#10826 macModel: overlapping calls share one read', async (t) => {
  mm.resetModelForTests();
  t.after(() => mm.resetModelForTests());
  let calls = 0;
  const exec = async () => { calls++; await new Promise((res) => setTimeout(res, 20)); return 'Mac16,11'; };
  const [a, b] = await Promise.all([mm.macModel({ platform: 'darwin', exec }), mm.macModel({ platform: 'darwin', exec })]);
  assert.equal(a, 'Mac16,11'); assert.equal(b, 'Mac16,11');
  assert.equal(calls, 1, 'two overlapping calls read twice');
});

test('#10826 macModel: a clock that went back after a failure reads again at once', async (t) => {
  mm.resetModelForTests();
  t.after(() => mm.resetModelForTests());
  let calls = 0;
  const T0 = 10_000_000;
  assert.equal(await mm.macModel({ platform: 'darwin', exec: async () => { calls++; throw new Error('x'); }, now: T0 }), null);
  assert.equal(await mm.macModel({ platform: 'darwin', exec: async () => { calls++; return 'Mac16,11'; }, now: T0 - 3_600_000 }), 'Mac16,11');
  assert.equal(calls, 2, 'a clock gone back kept the model out');
});

test('#10826 rollup: a change send carries the model too', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'macmodel-10826-w-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const c = coordinator();
  await oe.enroll('ACME-JOIN-1234', true, { root, remote: c });
  accept(root, [AGENTS_LINE, MODEL_LINE]);
  const macModel = async () => 'Mac16,11';
  const T = Date.UTC(2026, 11, 11, 12);
  assert.equal((await r.tick({ root, remote: c, sources: sources(), now: T, macModel })).reason, 'daily');
  const more = Object.assign(sources(), { survey: () => ({ ok: true, agents: [{ name: 'newbie', folder: '/g', job: null, profile: true }] }) });
  const res = await r.tick({ root, remote: c, sources: more, now: T + 11 * 60e3, macModel });
  assert.equal(res.reason, 'change', 'CONTROL: the second tick is a change send: ' + JSON.stringify(res));
  const bodies = c.sent.filter((x) => x.route === r.ROUTE).map((x) => x.body);
  assert.equal(bodies[bodies.length - 1].computerModel, 'Mac16,11');
});
