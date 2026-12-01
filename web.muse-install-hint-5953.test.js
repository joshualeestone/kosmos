'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#5953 slice 4: Meta's install step says the download's size before the press (Windows: /api/muse's
 * downloadAbout), says "being installed" while an install is under way (installing), and treats a pinned Muse Code
 * (Windows's "another Muse Code" refusal) as one a retry cannot change. Runs the page's own source.
 *
 *   node --test web.muse-install-hint-5953.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
function pageFnSource(name) {
  const start = PAGE.indexOf('function ' + name + '(');
  assert.notEqual(start, -1, name + ' is gone from the page');
  let depth = 0;
  for (let k = PAGE.indexOf('{', start); k < PAGE.length; k++) {
    if (PAGE[k] === '{') depth += 1;
    else if (PAGE[k] === '}') { depth -= 1; if (depth === 0) return PAGE.slice(start, k + 1); }
  }
  throw new Error('unbalanced ' + name);
}
function pageLine(prefix) {
  const at = PAGE.indexOf(prefix);
  assert.notEqual(at, -1, prefix + ' is gone from the page');
  return PAGE.slice(at, PAGE.indexOf('\n', at));
}
const api = new Function([pageLine('const MUSE_INSTALL_INTRO = '), pageLine('let MUSE_INSTALL_HINT = '),
  pageFnSource('museInstallHintFrom'), pageFnSource('museInstallIntro'),
  'return { from: museInstallHintFrom, intro: museInstallIntro, INTRO: MUSE_INSTALL_INTRO };'].join('\n'))();
const NOT_HERE = { enabled: true, installed: false, because: 'Muse Code is not on this computer', signedIn: false };

test('kosmos#5953: a Mac answer (no size) leaves the step\'s words as they were', () => {
  api.from(NOT_HERE);
  assert.equal(api.intro(), api.INTRO);
});

test('kosmos#5953: a Windows answer says the size before the press', () => {
  api.from({ ...NOT_HERE, downloadAbout: 'about 400 MB' });
  assert.equal(api.intro(), 'Meta Muse runs on Meta\'s Muse Code, which is not on this computer yet. Kosmos can install it for you: it is a download from Meta, about 400 MB.');
});

test('kosmos#5953: an install under way is said as that, not as "not on this computer"', () => {
  api.from({ ...NOT_HERE, installing: true, downloadAbout: 'about 400 MB' });
  assert.match(api.intro(), /installing Meta's Muse Code on this computer now/);
  assert.doesNotMatch(api.intro(), /not on this computer/);
});

test('kosmos#5953: installed, off, or a failed read says nothing of a size or an install; odd sizes are not shown', () => {
  for (const out of [{ ...NOT_HERE, installed: true, installing: true, downloadAbout: 'about 400 MB' }, { enabled: false, installing: true }, null]) {
    api.from({ ...NOT_HERE, installing: true });
    api.from(out);
    assert.equal(api.intro(), api.INTRO, JSON.stringify(out));
  }
  for (const odd of ['<b>400</b>', 'about 400 MB and more', 400, 'about MB']) {
    api.from({ ...NOT_HERE, downloadAbout: odd });
    assert.equal(api.intro(), api.INTRO, 'shown: ' + JSON.stringify(odd));
  }
});

test('kosmos#5953: the board\'s size words are ones the page shows', () => {
  api.from({ ...NOT_HERE, downloadAbout: require('./engine/museinstall').WIN32_DOWNLOAD_ABOUT });
  assert.match(api.intro(), /, about \d+ MB\.$/);
});

test('kosmos#5953: Windows\'s pinned-copy refusal is one the install step does not offer to retry', () => {
  const m = /const stuck = (\/[^\n]*?\/)\.test\(out\.error/.exec(PAGE);
  assert.ok(m, 'the install step\'s no-retry test is gone');
  const stuck = new Function('return ' + m[1])();
  const src = fs.readFileSync(nodePath.join(__dirname, 'engine', 'museinstall.js'), 'utf8');
  const words = /because: '(this board is set to use another Muse Code[^']*)'/.exec(src);
  assert.ok(words, 'museinstall\'s pinned-copy refusal is gone');
  assert.equal(stuck.test(words[1]), true, 'a pinned copy was offered Try again');
  assert.equal(stuck.test('Kosmos could not install Muse Code just now'), false, 'CONTROL: a failure a retry can change');
});
