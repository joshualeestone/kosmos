'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#9725 (Josh 12-02 15:21 and 15:22): the iPhone app deletes nothing. Settings' very last row reads "Delete Account",
   carries the open-outside icon and opens the Kosmos+ website's deletion page; the in-app delete screens are gone. Read
   from the source, as ios/LogicTests cannot reach a SwiftUI view. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ios = path.join(__dirname, 'ios', 'Kosmos');
const settings = fs.readFileSync(path.join(ios, 'SettingsView.swift'), 'utf8');

test('#9725: Delete Account is the last section of Settings', () => {
  const list = settings.match(/\n {16}List \{\n([\s\S]*?)\n {16}\}\n/);
  assert.ok(list, 'Settings has its List');
  const rows = list[1].split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('//'));
  assert.equal(rows[rows.length - 1], 'deleteAccount', `the last section is ${rows[rows.length - 1]}`);
});

test('#9725: the row opens the website with the open-outside icon, and deletes nothing in the app', () => {
  const section = settings.split('private var deleteAccount: some View {')[1];
  assert.ok(section, 'the deleteAccount section exists');
  const body = section.split('\n    }\n')[0];
  assert.match(body, /openURL\(Settings\.deleteAccountURL\(coordinator: coordinator\)\)/);
  assert.match(body, /Text\("Delete Account"\)/);
  assert.match(body, /Image\(systemName: "arrow\.up\.forward\.square"\)/);
  assert.match(body, /\.accessibilityIdentifier\("settings-delete-account"\)/);
  assert.doesNotMatch(settings, /DeleteAccountView/, 'the old in-app delete screen is still named in Settings');
  // Every other section: the word Delete and any delete id appear only in the deleteAccount section, so no other row
  // (a NavigationLink to a renamed screen included) offers deletion in the app.
  const others = (settings.split('private var deleteAccount: some View {')[0] + section.split('\n    }\n').slice(1).join('\n    }\n'))
    .split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
  assert.doesNotMatch(others, /"[^"\n]*\bDelete Account\b[^"\n]*"|"[^"\n]*delete-account[^"\n]*"|Delete my account/i,
    'another Settings row offers to delete the account');
});

test('#9725: the in-app delete flow is gone from the app', () => {
  for (const f of ['DeleteAccountView.swift', 'DeleteAccountLogic.swift']) {
    assert.equal(fs.existsSync(path.join(ios, f)), false, `${f} is still in the app`);
  }
  const all = fs.readdirSync(ios).filter((f) => f.endsWith('.swift')).map((f) => fs.readFileSync(path.join(ios, f), 'utf8')).join('\n');
  assert.doesNotMatch(all, /\/v1\/account\/delete/, 'the app still calls an account-delete route');
});
