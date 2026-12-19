'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11550: every main button (.borderedProminent) in the iPhone app is the ink pill: the app's tint (Palette.primary)
 * as its fill and Palette.card as its label, 18 to 1 in light and 16 to 1 in dark. The label half is checked on every one.
 * The fill half comes from the view around the button, which a source check cannot follow, so it is checked on the two
 * views shown outside the tabs (the lock screen and the invite sheet), which set it themselves. The pictures are in
 * DesignShotsUITests.testMainButtonsOutsideTheTabs.
 *
 *   node --test ios.main-buttons-11550.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const IOS = path.join(__dirname, 'ios', 'Kosmos');
const read = (f) => fs.readFileSync(path.join(IOS, f), 'utf8');
const code = (src) => src.split('\n').map((l) => l.replace(/(^|\s)\/\/.*$/, '$1')).join('\n');   // a comment may name either half

/* Each prominent button's own source: from the nearest Button or ShareLink above it to the style. */
function prominent(src) {
  const out = [];
  for (const m of src.matchAll(/\.buttonStyle\(\.borderedProminent\)/g)) {
    const before = src.slice(0, m.index);
    const at = Math.max(...[...before.matchAll(/\b(?:Button|ShareLink)\s*[({]/g)].map((b) => b.index), -1);
    out.push(at < 0 ? '' : before.slice(at));
  }
  return out;
}

test('#11550 every main button labels itself in the card colour', () => {
  let seen = 0;
  for (const f of fs.readdirSync(IOS).filter((n) => n.endsWith('.swift'))) {
    for (const b of prominent(code(read(f)))) {
      seen += 1;
      assert.match(b, /\.foregroundColor\([^\n]*Palette\.card/, f + ': a main button whose label is not Palette.card (white on near-white in dark): ' + b.slice(0, 120));
    }
  }
  assert.ok(seen >= 10, 'only ' + seen + ' main buttons were found; re-aim this test');
});

test('#11550 the two views shown outside the tabs set the ink themselves', () => {
  const content = code(read('ContentView.swift'));
  const at = content.indexOf('struct LockView: View {');
  assert.ok(at > -1, 'LockView moved or was renamed');
  assert.match(content.slice(at, content.indexOf('\n}\n', at)), /\.tint\(Palette\.primary\)/, 'the lock screen has no tint, so Unlock is system blue');
  assert.match(code(read('InviteStepView.swift')), /\.tint\(Palette\.primary\)/, 'the invite sheet has no tint, so its button is system blue');
});
