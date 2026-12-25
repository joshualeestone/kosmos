'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#4273)

/**
 * kosmos#11853: `kosmos task told <project> <n>` on a for-you hold. An agent told its person about the hold in a direct
 * message that did not say "task N", so noteTold could not see it; markTold marks the hold told by that agent's latest
 * message to the person, or refuses with why.
 *
 * ⚠️ SANDBOX BOTH ROOTS BEFORE REQUIRING anything that reads them.
 *
 *   node --test engine/holdtold-mark-11853.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-htm-data-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-htm-proj-'));
const FLEET_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-htm-fleet-'));
process.env.AGENT_WORKFORCE_WORKERS = path.join(FLEET_ROOT, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(FLEET_ROOT, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(FLEET_ROOT, 'launch');

const test = require('node:test');
const assert = require('node:assert/strict');
const projects = require('./projects');
const tasks = require('./tasks');
const taskchat = require('./taskchat');
const holdtold = require('./holdtold');

let seq = 0;
/* A project with leo and mara on it, and a task leo holds, put on hold (for the person unless forYou is false). */
function held(forYou = true) {
  const p = projects.create({ name: 'Mark ' + (++seq), agents: ['leo', 'mara'] });
  const t = tasks.create(p.id, { sentence: 'pick a price', who: 'leo' });
  tasks.setOnHold(p.id, t.number, true, forYou ? { forPerson: true, because: 'needs your yes' } : {});
  return { id: p.id, n: t.number };
}
const read = (id, n) => tasks.byNumber(projects.get(id), n);
/* When the hold was marked for the person, from the task's own history (what markTold reads). */
const markedAt = (h) => require('./askwait').markedSince(taskchat.read(h.id, h.n));
const msg = (from, ms, extra) => ({ from, at: new Date(ms).toISOString(), text: 'Which price do you want?', ...extra });

test('a direct message after the hold marks it told, by that message, as a reply tell', () => {
  const h = held();
  const since = markedAt(h);
  assert.ok(Number.isFinite(since), 'CONTROL: the hold has a for-you mark in its history');
  assert.equal(read(h.id, h.n).onHoldToldAt, undefined, 'CONTROL: not told before');
  const at = since + 60 * 1000;
  const out = holdtold.markTold('leo', h.id, h.n, { messages: [msg('leo', at)] });
  assert.deepEqual(out, { ok: true, at: new Date(at).toISOString(), first: true });
  const t = read(h.id, h.n);
  assert.equal(t.onHoldToldAt, new Date(at).toISOString(), 'the tell is dated by the message');
  assert.equal(t.onHoldToldVia, 'reply');
  assert.equal(t.onHoldToldCount, 1);
});

test('running it again for the same message changes nothing, and says so', () => {
  const h = held();
  const at = markedAt(h) + 1000;
  holdtold.markTold('leo', h.id, h.n, { messages: [msg('leo', at)] });
  const before = read(h.id, h.n);
  const again = holdtold.markTold('leo', h.id, h.n, { messages: [msg('leo', at)] });
  assert.equal(again.ok, true);
  assert.equal(again.already, true);
  assert.deepEqual(read(h.id, h.n), before, 'no second ask: count and times as they were');
});

test('already told by a later message: an older one never counts as a new ask (it could reopen an answer)', () => {
  const h = held();
  const since = markedAt(h);
  holdtold.noteTold('leo', { via: 'task', projectId: h.id, task: h.n, at: since + 5 * 60 * 1000 });
  const before = read(h.id, h.n);
  assert.ok(before.onHoldLastToldAt, 'CONTROL: told by a later message in the task\'s conversation');
  const out = holdtold.markTold('leo', h.id, h.n, { messages: [msg('leo', since + 60 * 1000)] });
  assert.equal(out.already, true);
  assert.deepEqual(read(h.id, h.n), before);
});

test('no message to the person since the hold: refused, nothing marked', () => {
  const h = held();
  const out = holdtold.markTold('leo', h.id, h.n, { messages: [] });
  assert.equal(out.ok, false);
  assert.equal(out.status, 409);
  assert.match(out.because, /no message since/);
  assert.equal(read(h.id, h.n).onHoldToldAt, undefined);
});

test('a message up to an hour before the hold counts (asked, then held); an older one does not', () => {
  const ok = held();
  const near = markedAt(ok) - 30 * 60 * 1000;
  assert.equal(holdtold.markTold('leo', ok.id, ok.n, { messages: [msg('leo', near)] }).ok, true);
  assert.equal(read(ok.id, ok.n).onHoldToldAt, new Date(near).toISOString());
  const old = held();
  const far = markedAt(old) - holdtold.MARK_TOLD_BEFORE_MS - 1000;
  const out = holdtold.markTold('leo', old.id, old.n, { messages: [msg('leo', far)] });
  assert.equal(out.ok, false, 'an older message is not this question');
  assert.equal(read(old.id, old.n).onHoldToldAt, undefined);
});

test('only the agent\'s own words count: another agent\'s message and Kosmos\'s own line in its name are not a tell', () => {
  const h = held();
  const since = markedAt(h);
  const out = holdtold.markTold('leo', h.id, h.n, { messages: [msg('mara', since + 1000), msg('leo', since + 2000, { kosmos: true })] });
  assert.equal(out.ok, false);
  assert.equal(read(h.id, h.n).onHoldToldAt, undefined);
  // CONTROL: the same list with one real message from leo marks it.
  assert.equal(holdtold.markTold('leo', h.id, h.n, { messages: [msg('mara', since + 1000), msg('leo', since + 3000)] }).ok, true);
});

test('the latest message is the one used', () => {
  const h = held();
  const since = markedAt(h);
  const out = holdtold.markTold('leo', h.id, h.n, { messages: [msg('leo', since + 9000), msg('leo', since + 1000)] });
  assert.equal(out.at, new Date(since + 9000).toISOString());
});

test('refusals: not a for-you hold, a holder of no part, no such task or project, no agent', () => {
  const plain = held(false);
  assert.equal(holdtold.markTold('leo', plain.id, plain.n, { messages: [msg('leo', Date.now())] }).status, 409);
  const h = held();
  const later = [msg('mara', Date.now() + 1000)];
  assert.equal(holdtold.markTold('mara', h.id, h.n, { messages: later }).status, 403, 'mara holds no part of it');
  assert.equal(holdtold.markTold('leo', h.id, 999, { messages: [] }).status, 404);
  assert.equal(holdtold.markTold('leo', 'no-such-project', h.n, { messages: [] }).status, 404);
  assert.equal(holdtold.markTold('', h.id, h.n, { messages: [] }).status, 400);
  assert.equal(read(h.id, h.n).onHoldToldAt, undefined, 'none of them marked anything');
});

test('a hold with no for-you mark in its history is refused, not dated by a guess', () => {
  const h = held();
  const out = holdtold.markTold('leo', h.id, h.n, { events: [], messages: [msg('leo', Date.now())] });
  assert.equal(out.status, 409);
  assert.match(out.because, /no record of when/);
});
