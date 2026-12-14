'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10943: removing the default Claude account must stick. Josh, 12-12, setting up another person's computer:
   "when we hit disconnect on my Claude account, it won't go away." Removing it records which account was removed;
   while the default holds that same account it stays out of list() (every live check, notice and move target reads
   it), even when a Claude session writes the sign-in back; a different account, or an undo, ends it. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-claude-defremoved-'));
process.env.AGENT_WORKFORCE_HOME = SANDBOX;
const accounts = require('./accounts');
const store = require('./store');

test.after(() => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

const DEF = nodePath.join(SANDBOX, '.claude');
const CFG = nodePath.join(SANDBOX, '.claude.json');
function signIn(email, org) {
  fs.mkdirSync(DEF, { recursive: true });
  let keep = {};
  try { keep = JSON.parse(fs.readFileSync(CFG, 'utf8')); } catch { /* new */ }
  keep.oauthAccount = { emailAddress: email, ...(org ? { organizationUuid: org } : {}) };
  fs.writeFileSync(CFG, JSON.stringify(keep));
}
function second() {
  const dir = nodePath.join(SANDBOX, '.claude-second');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(nodePath.join(dir, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'second@example.com' } }));
}
const hasDefault = () => accounts.list().some((a) => a.isDefault);
function reset() { accounts.clearRemovedDefault(); try { fs.rmSync(CFG, { force: true }); } catch { /* none */ } }

test('kosmos#10943: a removed default stays out of the list even when a session writes the same sign-in back', () => {
  reset(); second();
  signIn('owner@example.com', 'org-1');
  assert.equal(hasDefault(), true, 'CONTROL: the default is listed before it is removed');
  const got = accounts.forgetAccount(DEF, []);
  assert.equal(got.ok, true);
  assert.equal(got.wasDefault, true);
  assert.equal(accounts.removedDefault().email, 'owner@example.com', 'removing it records which account was removed');
  assert.ok(accounts.removedDefault().at, 'and when');
  assert.ok(fs.existsSync(nodePath.join(store.ROOT, 'claude-default-removed.json')), 'in Kosmos\'s own data folder');
  assert.equal(hasDefault(), false, 'gone after the remove');
  signIn('owner@example.com', 'org-1');   // a Claude session still running on the folder writes its sign-in back
  assert.equal(hasDefault(), false, 'the same account written back stays hidden');
  signIn('OWNER@example.com', 'org-1');
  assert.equal(hasDefault(), false, 'case does not matter for the email');
  assert.equal(accounts.list().length, 1, 'the other account is still listed');
});

test('kosmos#10943: a different account in the default folder shows, and ends the removal', () => {
  reset(); signIn('owner@example.com');
  accounts.forgetAccount(DEF, []);
  signIn('someone-else@example.com');
  assert.equal(hasDefault(), true, 'a different account shows normally');
  assert.equal(accounts.removedDefault(), null, 'and the removal is over');
  signIn('owner@example.com');
  assert.equal(hasDefault(), true, 'so the first account signing in again later shows too');
});

test('kosmos#10943: the same email in a different organization is a different account', () => {
  reset(); signIn('owner@example.com', 'org-1');
  accounts.forgetAccount(DEF, []);
  signIn('owner@example.com', 'org-2');
  assert.equal(hasDefault(), true);
});

test('kosmos#10943: undo (clearRemovedDefault) shows the same account again', () => {
  reset(); signIn('owner@example.com');
  accounts.forgetAccount(DEF, []);
  signIn('owner@example.com');
  assert.equal(hasDefault(), false);
  accounts.clearRemovedDefault();
  assert.equal(hasDefault(), true);
});

test('kosmos#10943: a refused remove (an agent on the default) records nothing', () => {
  reset(); signIn('owner@example.com');
  const got = accounts.forgetAccount(DEF, ['Gus']);
  assert.equal(got.ok, false);
  assert.equal(accounts.removedDefault(), null);
  assert.equal(hasDefault(), true);
});

test('kosmos#10943: removing a default with no sign-in records nothing and fails nothing', () => {
  reset(); fs.mkdirSync(DEF, { recursive: true });
  const got = accounts.forgetAccount(DEF, []);
  assert.equal(got.ok, true);
  assert.equal(accounts.removedDefault(), null);
  assert.equal(got.sticks, null, 'review 3 W4: nothing to record is not a failed record');
});

test('kosmos#10943 review 1: a sign-in written back without its email neither shows nor ends the removal', () => {
  reset(); signIn('owner@example.com');
  accounts.forgetAccount(DEF, []);
  fs.writeFileSync(CFG, JSON.stringify({ oauthAccount: { organizationUuid: 'org-1' } }));   // email not written yet
  assert.equal(hasDefault(), false);
  assert.ok(accounts.removedDefault(), 'the removal is still recorded');
  assert.ok(accounts.hiddenDefault(), 'review 3 W1: and it is reported as hidden, so Show it is offered for it');
  signIn('owner@example.com');
  assert.equal(hasDefault(), false, 'so the email landing later keeps it hidden');
});

test('kosmos#10943 review 8: removing the default through the Delete door records it the same way', () => {
  reset(); signIn('owner@example.com');
  assert.equal(accounts.removeAccount(DEF, []).ok, true);
  signIn('owner@example.com');
  assert.equal(hasDefault(), false);
});

test('kosmos#10943 review 2.3: a removal that could not be recorded says so (sticks: false), and nothing is hidden', () => {
  reset(); signIn('owner@example.com');
  /* The record cannot be written: a non-empty folder sits at its path, so the atomic rename onto it fails on every
     platform (kosmos#10913: a read-only folder made with chmod is not read-only on Windows, so the write went through). */
  const blocked = nodePath.join(store.ROOT, 'claude-default-removed.json');
  fs.mkdirSync(blocked, { recursive: true });
  fs.writeFileSync(nodePath.join(blocked, 'keep'), 'x');
  let got;
  try { got = accounts.forgetAccount(DEF, []); } finally { fs.rmSync(blocked, { recursive: true, force: true }); }
  assert.equal(got.ok, true, 'the sign-in is still cleared');
  assert.equal(got.sticks, false);
  assert.equal(accounts.removedDefault(), null);
  reset(); signIn('owner@example.com');
  assert.equal(accounts.forgetAccount(DEF, []).sticks, true, 'CONTROL: a writable data folder records it');
});
