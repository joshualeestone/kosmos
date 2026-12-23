'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11775: a computer that signed in before #11773 holds no Kosmos+ email, so its company admin is never offered
 * an admin key. The coordinator's standing answer now names the email of the account this computer is registered to
 * (kosmos-relay standingemail-11775), and the standing refresh saves it.
 *
 *   node --test engine/remote-standingemail-11775.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-stemail-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
const STATE = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-stemail-state-'));
process.env.AGENT_WORKFORCE_TUNNEL_STATE = STATE;
const remote = require('../engine/remote');
const standing = require('../engine/mac-standing');

function enroll(id) {
  for (const f of ['address', 'tls.crt', 'tls.key']) fs.writeFileSync(path.join(STATE, f), 'x');
  fs.writeFileSync(path.join(STATE, 'mac_id'), id || 'mac-1');
}
function writeSettings(o) { fs.mkdirSync(path.dirname(remote.FILE), { recursive: true }); fs.writeFileSync(remote.FILE, JSON.stringify(o) + '\n'); }
const savedEmail = () => remote.read().email;
const stale = { on: true, standing: 'good', standing_at: 1 };
let asked = 0;
// Every refresh here must really ask: a refresh that returned early would pass the "nothing saved" cases untested.
const refresh = async (fetcher) => {
  const before = asked;
  await remote.refreshStandingIfStale({ now: 10 ** 12, ttlMs: 60000, fetcher: async () => { asked++; return fetcher(); } });
  assert.equal(asked, before + 1, 'the refresh did not ask');
};

test('parseEmail: the answer\'s email, trimmed; null when absent or not an address', () => {
  assert.equal(standing.parseEmail({ standing: 'good', email: ' her@example.com ' }), 'her@example.com');
  assert.equal(standing.parseEmail(JSON.stringify({ standing: 'good', email: 'her@example.com' })), 'her@example.com');
  assert.equal(standing.parseEmail({ standing: 'good' }), null, 'an older coordinator sends none');
  for (const bad of ['', 'no-at-sign', '@example.com', 'two words@example.com', 'her\u0000@example.com', 'her\u202e@example.com', 'her\u0085@example.com', 'her\u200b@example.com', 'her\u061c@example.com', 'her\ue000@example.com', 'her\ud800@example.com', 'her@', 'a@', 'x'.repeat(310) + '@example.com', 42, null]) {
    assert.equal(standing.parseEmail({ standing: 'good', email: bad }), null, JSON.stringify(bad));
  }
  assert.equal(standing.parseEmail('not json'), null);
});

test('a computer with no saved email saves the one the standing answer names', async () => {
  enroll();
  writeSettings({ ...stale });
  await refresh(async () => ({ standing: 'good', email: 'her@example.com' }));
  assert.equal(savedEmail(), 'her@example.com');
  assert.equal(remote.kosmosPlus(), true, 'the standing itself is still saved');
});

test('kosmos#11784: a different saved email is replaced by the one the answer names', async () => {
  enroll();
  writeSettings({ ...stale, email: 'other@example.com' });
  await refresh(async () => ({ standing: 'good', email: 'her@example.com' }));
  assert.equal(savedEmail(), 'her@example.com');
});

test('kosmos#11784: the same address in another case, or with spaces around it, is left as it is', async () => {
  enroll();
  writeSettings({ ...stale, email: ' Her@Example.com ' });
  await refresh(async () => ({ standing: 'good', email: 'her@example.com' }));
  assert.equal(savedEmail(), ' Her@Example.com ');
});

test('a saved email that is only spaces counts as none', async () => {
  enroll();
  writeSettings({ ...stale, email: '   ' });
  await refresh(async () => ({ standing: 'good', email: 'her@example.com' }));
  assert.equal(savedEmail(), 'her@example.com');
});

test('no email in the answer, or a string-only fetcher, changes nothing', async () => {
  enroll();
  writeSettings({ ...stale });   // empty, so only the null check can stop a save
  await refresh(async () => ({ standing: 'good', email: null }));
  assert.equal(savedEmail() || '', '');
  writeSettings({ ...stale });
  await refresh(async () => 'good');
  assert.equal(savedEmail() || '', '', 'the older string answer saves no email');
  assert.equal(remote.kosmosPlus(), true);
});

test('an answer about an identity that changed while it was out saves nothing', async () => {
  enroll('mac-1');
  writeSettings({ ...stale });
  await refresh(async () => { enroll('mac-2'); return { standing: 'good', email: 'her@example.com' }; });
  assert.equal(savedEmail() || '', '');
});

test('an answer that arrives after the computer stopped being enrolled saves nothing', async () => {
  enroll();
  writeSettings({ ...stale });
  // tls.crt, not mac_id: the identity stays the same, so only the enrolment arm of the guard can stop this.
  await refresh(async () => { fs.rmSync(path.join(STATE, 'tls.crt'), { force: true }); return { standing: 'good', email: 'her@example.com' }; });
  assert.equal(savedEmail() || '', '');
});

test('when the standing itself cannot be written, the email save is not tried (no failure line every poll)', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, async () => {
  enroll();
  writeSettings({ ...stale });
  const dir = path.dirname(remote.FILE);
  const realWrite = process.stderr.write;
  let stderr = '';
  fs.chmodSync(dir, 0o500);
  process.stderr.write = (chunk) => { stderr += String(chunk); return true; };
  try {
    await refresh(async () => ({ standing: 'good', email: 'her@example.com' }));
  } finally {
    process.stderr.write = realWrite;
    fs.chmodSync(dir, 0o700);
  }
  assert.equal(savedEmail() || '', '');
  assert.doesNotMatch(stderr, /could not save the Kosmos\+ email/);
});

test('a Forget under way when the answer comes saves nothing', async () => {
  enroll();
  writeSettings({ ...stale });
  try {
    await refresh(async () => { remote.setForgettingForTests(true); return { standing: 'good', email: 'her@example.com' }; });
  } finally {
    remote.setForgettingForTests(false);
  }
  assert.equal(savedEmail() || '', '');
});

test('kosmos#11784: with another email saved, no email in the answer changes nothing', async () => {
  enroll();
  writeSettings({ ...stale, email: 'other@example.com' });
  await refresh(async () => ({ standing: 'good', email: null }));
  assert.equal(savedEmail(), 'other@example.com');
});

test('kosmos#11784: with another email saved, an identity changed while the answer was out changes nothing', async () => {
  enroll('mac-a');
  writeSettings({ ...stale, email: 'other@example.com' });
  await refresh(async () => { enroll('mac-b'); return { standing: 'good', email: 'her@example.com' }; });
  assert.equal(savedEmail(), 'other@example.com');
});

test('kosmos#11784: with another email saved, a Forget under way changes nothing', async () => {
  enroll();
  writeSettings({ ...stale, email: 'other@example.com' });
  try {
    await refresh(async () => { remote.setForgettingForTests(true); return { standing: 'good', email: 'her@example.com' }; });
  } finally {
    remote.setForgettingForTests(false);
  }
  assert.equal(savedEmail(), 'other@example.com');
});

test('kosmos#11784: a non-ASCII capital is not folded, so a look-alike saved email is replaced', async () => {
  enroll();
  writeSettings({ ...stale, email: 'her@example.\u212Aom' });
  await refresh(async () => ({ standing: 'good', email: 'her@example.kom' }));
  assert.equal(savedEmail(), 'her@example.kom');
});
