'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
// kosmos#10797: the prompt of Codex and Gemini, read from screens recorded from the real programs (colours kept).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const status = require('./status');
const at = (f) => path.join(__dirname, '..', 'test-support', f);
const read = (runner, f) => status.promptText(runner, fs.readFileSync(at(f), 'utf8'));
const screen = (runner, what) => runner + '-screens/prompt-' + what + '-' + (runner === 'gemini' ? '0.61.0' : '0.169.0') + '.ansi';
const SIZES = ['80x40', '200x50', '80x24'];
const LINE = '[from bob] LEFTOVER please read the 2 files';

for (const runner of ['gemini', 'codex']) test('#10797: ' + runner + ': an empty prompt, a line and the end of a long one are told apart at every size', () => {
  for (const size of SIZES) {
    const empty = read(runner, screen(runner, size + '-empty'));
    assert.deepEqual([empty.ok, empty.text], [true, ''], size);
    assert.equal(read(runner, screen(runner, size + '-line')).text, LINE, size);
    const long = read(runner, screen(runner, size + '-long'));
    assert.ok(long.ok && long.text.length > 400 && /is a longer part of this/.test(long.text), size + ': ' + JSON.stringify(long).slice(0, 200));
    if (runner === 'codex') assert.match(long.text, /END$/, size);
    assert.deepEqual([empty.cut, long.cut], [false, size !== '200x50'], size + ': is a part out of sight');
  }
});

test('#10797: no prompt is read where a question covers it, nor a line that was sent earlier', () => {
  for (const size of SIZES) assert.deepEqual(read('codex', screen('codex', size + '-question')), { ok: false }, size);
  const shots = (dir, re) => fs.readdirSync(at(dir)).filter((f) => re.test(f)).map((f) => dir + '/' + f);
  const menus = [...shots('codex-screens', /^hook-review.*\.txt$/).map((f) => ['codex', f]), ...shots('gemini-screens', /^question-(0|1of2|44cols|multiselect)/).map((f) => ['gemini', f])];
  assert.ok(menus.length > 15, 'CONTROL: the recorded questions were found');
  for (const [runner, f] of menus) { const r = read(runner, f); assert.ok(!r.ok || r.text === '', f + ': ' + JSON.stringify(r).slice(0, 200)); }
  // The line stands higher up as a sent one, and the program is at work: no prompt of its own below.
  assert.deepEqual(status.promptText('codex', '› ' + LINE + '\n\n• Working (3s)\n\n  \x1b[2mgpt-5.4 default\x1b[0m · ~/proj\n'), { ok: false });
  assert.equal(status.promptText('codex', '› ' + LINE + '\n\n• Done.\n\n› \x1b[2mAsk Codex to do anything\x1b[0m\n\n  \x1b[2mgpt-5.4 default\x1b[0m · ~/proj\n').text, '');
  assert.deepEqual(status.promptText('antigravity', '› ' + LINE), { ok: false }, 'a provider with no reader');
});

test('#10797: gemini: a line it took, with its prompt not drawn below it, is not read as the prompt', () => {
  const band = ['\u2584'.repeat(80), ' > ' + LINE, '\u2580'.repeat(80)];
  const foot = [' workspace (/directory)', ' /proj'];
  assert.deepEqual(status.promptText('gemini', [...band, '\u2500'.repeat(80), ' YOLO Ctrl+Y', ...foot, ''].join('\n')), { ok: false });
  assert.equal(status.promptText('gemini', [...band, ...foot, ''].join('\n')).ok, true, 'CONTROL: without the rule it is one');
});

test('#10797: codex: words added under an empty row are read too, in a narrow window as well; a prompt without its last rows is unknown', () => {
  assert.equal(read('codex', screen('codex', '44x40-empty')).text, '');
  assert.equal(read('codex', screen('codex', '44x40-line')).text, LINE);
  for (const size of ['80x40', '44x40']) assert.equal(read('codex', screen('codex', size + '-added')).text, LINE + ' my own words here', size);
  assert.deepEqual(status.promptText('codex', '\u203a ' + LINE + '\n\n  my own words here\n'), { ok: false });
  const under = (n) => status.promptText('codex', '\u203a ' + LINE + '\n\n' + '  \x1b[33mcoloured\x1b[39m\n'.repeat(n)).ok;
  assert.deepEqual([under(4), under(5)], [true, false], 'more rows than its own last ones');
});

test('#10797: grok: an empty prompt, a line and a long one; its own suggestion is not a typed line; no prompt under a question', () => {
  const line = '[from bob] please read the two files and say which of them is newer, then write one short line about it in this room';
  for (const size of ['80x40', '44x40']) {
    const g = (what) => read('grok', 'grok-screens/prompt-' + size + '-' + what + '-1.0.41.ansi');
    for (const what of ['empty', 'suggestion']) assert.deepEqual([g(what).ok, g(what).text], [true, ''], size + ' ' + what);
    assert.match(fs.readFileSync(at('grok-screens/prompt-' + size + '-suggestion-1.0.41.ansi'), 'utf8'), /\u276f [^\n]*Thank you, noted/, 'CONTROL: the suggestion is drawn there');
    assert.deepEqual([g('line').text, g('line').cut], [line, false], size);
    const long = g('long');
    assert.ok(long.cut && long.text.length > 400 && /word60 is a longer part of this message,$/.test(long.text) && !/[\u2584\u2588\u2502]/.test(long.text), size + ': ' + JSON.stringify(long).slice(0, 300));
  }
  const all = fs.readFileSync(at('grok-screens/prompt-80x40-long-1.0.41.ansi'), 'utf8');
  const whole = status.promptText('grok', all).text;
  for (let c = 0x2581; c <= 0x2588; c += 1) assert.equal(status.promptText('grok', all.replace('\u2584', String.fromCharCode(c))).text, whole, 'the bar may begin with ' + String.fromCharCode(c));
  const lineShot = fs.readFileSync(at('grok-screens/prompt-80x40-line-1.0.41.ansi'), 'utf8').trimEnd();
  assert.equal(status.promptText('grok', lineShot + '\nmore\nof\nsomething else\n').ok, false, 'a box with more than its two rows below is not the prompt');
  const questions = fs.readdirSync(at('grok-screens')).filter((f) => /^question-(?!unfocused|draft)/.test(f));
  assert.ok(questions.length > 8, 'CONTROL: the recorded questions were found');
  for (const f of questions) assert.deepEqual(read('grok', 'grok-screens/' + f), { ok: false }, f);
});
