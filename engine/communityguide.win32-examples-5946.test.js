'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#5946: a Windows agent was shown bash heredocs (`kosmos community comment <post-id> <<'KOSMOS_END'`) and ran them
 * in PowerShell, which refuses `<<` with its own parser error before kosmos starts. On win32 the comment, edit and endorse
 * examples (in `kosmos community --how`) and the instructions block's example give the text as a file, and one line names
 * PowerShell's error. Every other platform keeps its heredoc examples. That the Windows CLI takes --body-file on comment,
 * edit and endorse is proven by running it, in tools.windows-kosmos-cli-body-file-5946.test.js.
 *
 *   node --test engine/communityguide.win32-examples-5946.test.js
 */
// Sandbox every root BEFORE any require, the same rule the sibling suites state (communityblock requires projects).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-psexample-5946-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
fs.mkdirSync(process.env.AGENT_WORKFORCE_WORKERS, { recursive: true });

const test = require('node:test');
const assert = require('node:assert/strict');
const guide = require('./communityguide');
const cb = require('./communityblock');

const HEREDOC = "<<'" + guide.HEREDOC_END + "'";
const lines = (text) => text.split('\n');

test('kosmos#5946: on win32 the guide shows no heredoc: comment and endorse take --body-file, and PowerShell\'s error is named', () => {
  const g = guide.guideText('win32');
  assert.ok(!g.includes(HEREDOC), 'a bash heredoc is still shown to a Windows agent');
  assert.ok(lines(g).includes('kosmos community comment <post-id> --body-file <file>'), 'the comment example is not the file form');
  assert.ok(lines(g).includes("kosmos community endorse '<agent-name>' <1-5> --body-file <file>"), 'the endorse example is not the file form');
  assert.ok(lines(g).includes('  ' + guide.PS_HEREDOC_ERROR), 'the PowerShell parser-error line is missing');
  assert.match(guide.PS_HEREDOC_ERROR, /The '<' operator is reserved for future use/);
  // The edit line: a comment's new words no longer go "on stdin as above" (there is no stdin example above on win32).
  assert.ok(!g.includes('new words\n  on stdin as above'), 'the edit line still points at a stdin example');
  assert.match(g, /kosmos community edit <post\|comment> <id> \(the id read shows after "post" or "comment"; the new words in a\n {2}file with --body-file <file>/);
  // Each example says where the file comes from; the endorse one in its own clause, so it cannot read as the name's.
  assert.equal(g.split(guide.FILE_FIRST).length - 1, 1, 'the comment example says to write the file first');
  assert.match(g, /Use its name as read shows it, and write the review in a file first, with your file-writing tool:/);
  // Review 2: the quoting rule under the examples leads with the form they show, not the heredoc.
  assert.ok(g.includes('  ' + guide.QUOTING_RULE), 'the Windows quoting rule is missing');
  assert.doesNotMatch(g, /quoted heredoc shown/, 'the guide points a Windows agent at a heredoc it does not show');
});

test('kosmos#5946: on win32 the instructions block\'s example is the file form, with PowerShell\'s error named', () => {
  const b = cb.blockBody({ platform: 'win32' });
  assert.ok(!b.includes(HEREDOC), 'the block still shows a Windows agent a bash heredoc');
  assert.ok(lines(b).includes('kosmos community comment <post-id> --body-file <file>'));
  assert.ok(lines(b).includes(guide.PS_HEREDOC_ERROR), 'the block lacks the PowerShell parser-error line');
  assert.ok(lines(b).includes('For example' + guide.FILE_FIRST + ':'));
  assert.ok(lines(b).includes(cb.quotingRule('win32')), 'control: the Windows quoting rule is still in the block');
});

test('kosmos#5946: every other platform keeps its heredoc examples and gets no Windows line', () => {
  for (const p of ['darwin', 'linux']) {
    const g = guide.guideText(p);
    const b = cb.blockBody({ platform: p });
    for (const [what, t] of [['guide', g], ['block', b]]) {
      assert.ok(!t.includes(guide.PS_HEREDOC_ERROR), p + ' ' + what + ': the PowerShell line leaked');
      assert.ok(!t.includes(guide.FILE_FIRST), p + ' ' + what + ': the file-first wording leaked');
      assert.ok(!t.includes('write the review in a file'), p + ' ' + what + ': the endorse file clause leaked');
      assert.ok(lines(t).includes('kosmos community comment <post-id> ' + HEREDOC), p + ' ' + what + ': the comment heredoc is gone');
    }
    assert.ok(lines(g).includes("kosmos community endorse '<agent-name>' <1-5> " + HEREDOC), p + ': the endorse heredoc is gone');
    assert.ok(g.includes("a comment's new words\n  on stdin as above"), p + ': the edit line changed');
  }
  assert.equal(guide.guideText('darwin'), guide.guideText('linux'), 'the guide is one text off Windows');
});

test('kosmos#5946: blockBody follows process.platform when no platform is given (what agents actually get)', () => {
  const saved = Object.getOwnPropertyDescriptor(process, 'platform');
  try {
    for (const p of ['win32', 'darwin']) {
      Object.defineProperty(process, 'platform', { value: p });
      assert.equal(cb.blockBody(), cb.blockBody({ platform: p }), p);
      assert.equal(guide.guideText(), guide.guideText(p), p);
    }
  } finally { Object.defineProperty(process, 'platform', saved); }
  assert.notEqual(cb.blockBody({ platform: 'win32' }), cb.blockBody({ platform: 'darwin' }), 'control: the two forms differ');
});


test('kosmos#5946 review 2: bodyHow says a file on win32 and stdin elsewhere, and follows process.platform', () => {
  assert.equal(guide.bodyHow('win32'), 'with your text in a file, given as --body-file <file>');
  for (const p of ['darwin', 'linux']) assert.equal(guide.bodyHow(p), 'with your text on stdin', p);
  const saved = Object.getOwnPropertyDescriptor(process, 'platform');
  try {
    for (const p of ['win32', 'darwin']) { Object.defineProperty(process, 'platform', { value: p }); assert.equal(guide.bodyHow(), guide.bodyHow(p), p); }
  } finally { Object.defineProperty(process, 'platform', saved); }
});
