'use strict';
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
  }
});

test('#10797: no prompt is read where a question covers it, nor a line that was sent earlier', () => {
  for (const size of SIZES) assert.deepEqual(read('codex', screen('codex', size + '-question')), { ok: false }, size);
  const shots = (dir, re) => fs.readdirSync(at(dir)).filter((f) => re.test(f)).map((f) => dir + '/' + f);
  const menus = [...shots('codex-screens', /^hook-review.*\.txt$/).map((f) => ['codex', f]), ...shots('gemini-screens', /^question-(0|1of2|44cols|multiselect)/).map((f) => ['gemini', f])];
  assert.ok(menus.length > 15, 'CONTROL: the recorded questions were found');
  for (const [runner, f] of menus) { const r = read(runner, f); assert.ok(!r.ok || r.text === '', f + ': ' + JSON.stringify(r).slice(0, 200)); }
  // The line stands higher up as a sent one, and the program is at work: no prompt of its own below.
  assert.deepEqual(status.promptText('codex', '› ' + LINE + '\n\n• Working (3s)\n\n  gpt-5.4 default · ~/proj\n'), { ok: false });
  assert.equal(status.promptText('codex', '› ' + LINE + '\n\n• Done.\n\n› \x1b[2mAsk Codex to do anything\x1b[0m\n\n  gpt-5.4 default · ~/proj\n').text, '');
  assert.deepEqual(status.promptText('grok', '› ' + LINE), { ok: false }, 'a provider with no reader');
});
