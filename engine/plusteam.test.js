'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10414: which prebuilt teams come with Kosmos+, and the three ways a computer without it is told no.
   Pure: every read of Kosmos+ goes through a stand-in for engine/remote.js, so nothing here reads this computer. */
const test = require('node:test');
const assert = require('node:assert/strict');
const plusteam = require('./plusteam');

const WF = { key: 'payables', workflow: { promise: 'Pay on time', setup: [{ key: 'erp', ask: 'Which system?' }] } };
const FREE = { key: 'marketing' };
const cat = (teams) => ({ team: (k) => teams.find((t) => t.key === k) || null });
let refreshed = 0;
const remote = (o) => ({
  enrolled: () => o.enrolled, kosmosPlus: () => o.plus,
  read: () => ({ ok: true, standing: o.standing }),
  refreshStandingIfStale: async () => { refreshed += 1; },
});

test('#10414: a team with a workflow block comes with Kosmos+, read or not; a team without one is free', () => {
  assert.equal(plusteam.requires(WF), true);
  assert.equal(plusteam.requires({ key: 'x', workflow: 'not a block the board can read' }), true, 'a malformed block still locks, never frees');
  assert.equal(plusteam.requires(FREE), false, 'CONTROL: a department team is free');
  assert.equal(plusteam.requires({ key: 'x', workflow: null }), false);
  assert.equal(plusteam.requires(null), false);
});

test('#10414: a free team is never read against Kosmos+ at all (CONTROL: the same computer is refused a workflow team)', () => {
  let asked = 0;
  const r = { enrolled: () => { asked += 1; return false; }, kosmosPlus: () => false, read: () => ({ ok: true, standing: '' }), refreshStandingIfStale: async () => {} };
  assert.equal(plusteam.forTeam('marketing', cat([WF, FREE]), { remote: r }), null);
  assert.equal(asked, 0, 'the free team asked nothing');
  assert.equal(plusteam.forTeam('payables', cat([WF, FREE]), { remote: r }).have, false);
  assert.equal(asked, 1);
});

test('#10414: a subscriber may add a workflow team', () => {
  assert.deepEqual(plusteam.forTeam('payables', cat([WF]), { remote: remote({ enrolled: true, plus: true, standing: 'good' }) }), { required: true, have: true });
});

test('#10414: signed in without Kosmos+ is told the team comes with it', () => {
  const p = plusteam.forTeam('payables', cat([WF]), { remote: remote({ enrolled: true, plus: false, standing: 'lapsed' }) });
  assert.deepEqual(p, { required: true, have: false, reason: 'not-plus', because: plusteam.NOT_PLUS });
});

test('#10414: not signed in is told to sign in, never let through', () => {
  const p = plusteam.forTeam('payables', cat([WF]), { remote: remote({ enrolled: false, plus: true, standing: 'good' }) });
  assert.equal(p.have, false, 'a stale good standing on a computer that is not signed in does not open it');
  assert.equal(p.reason, 'signed-out');
  assert.equal(p.because, plusteam.SIGNED_OUT);
});

test('#10414: a standing never read says it cannot tell, asks the coordinator now, and does not open', () => {
  refreshed = 0;
  const p = plusteam.forTeam('payables', cat([WF]), { remote: remote({ enrolled: true, plus: false, standing: '' }) });
  assert.equal(p.have, false);
  assert.equal(p.reason, 'cannot-tell');
  assert.equal(refreshed, 1, 'a refresh was started so the next try can tell');
});

test('#10414: every read that throws answers no, never yes', () => {
  const boom = () => { throw new Error('unreadable'); };
  const r = { enrolled: () => true, kosmosPlus: boom, read: boom, refreshStandingIfStale: boom };
  const p = plusteam.forTeam('payables', cat([WF]), { remote: r });
  assert.equal(p.have, false);
  assert.equal(p.reason, 'cannot-tell');
  assert.throws(() => plusteam.forTeam('payables', { team: boom }, { remote: r }), /unreadable/, 'an unreadable catalogue is thrown to the caller (its 503), never read as a free team');
  assert.equal(plusteam.access({ remote: { enrolled: boom } }).reason, 'signed-out');
});

test('#10414: the sentences a person reads carry no em dash and say where to go', () => {
  for (const s of [plusteam.NOT_PLUS, plusteam.SIGNED_OUT, plusteam.CANNOT_TELL]) assert.ok(!/\u2014/.test(s), s);
  assert.match(plusteam.SIGNED_OUT, /Kosmos Settings on your computer, under Kosmos\+/);
});
