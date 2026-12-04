'use strict';
/* kosmos#9829 item 3: `kosmos post`'s usage line names --file, on both CLIs. It was explained only in the note after
   the line, so a reader of the line alone did not learn it existed.
   node --test cli.post-usage-9829.test.js */
require('./test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const wincli = require('./tools/windows/kosmos-cli');

const ROOT = __dirname;
const USAGE = /Usage: kosmos post (\[[^\]]+\] )*<project-id>/g;

test('kosmos#9829: every post usage line in both CLIs names --file among its options', () => {
  for (const f of ['install/kosmos', 'tools/windows/kosmos-cli.js']) {
    const lines = fs.readFileSync(path.join(ROOT, f), 'utf8').match(USAGE) || [];
    assert.ok(lines.length >= 1, f + ': CONTROL: no post usage line found, so this check would pass on nothing');
    for (const l of lines) assert.ok(l.includes('[--file <path>]'), f + ': a post usage line without --file: ' + l);
  }
  assert.ok(!'Usage: kosmos post [--stdin] <project-id>'.match(USAGE)[0].includes('[--file <path>]'), 'CONTROL: the check sees a line without it');
});

test('kosmos#9829: the Mac CLI prints it when post is given no project', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-postusage-home-'));
  const r = spawnSync('bash', [path.join(ROOT, 'install', 'kosmos'), 'post'], {
    encoding: 'utf8', env: { PATH: process.env.PATH, HOME: home, KOSMOS_HOME: home, KOSMOS_PORT: '9', TMUX: '', TMUX_PANE: '' } });
  if (typeof r.status !== 'number') throw new Error('the Mac CLI gave no exit code: ' + (r.error ? r.error.message : r.signal));   // #3628
  assert.notEqual(r.status, 0, 'post with no project is a usage error');
  assert.match(r.stdout + r.stderr, /Usage: kosmos post [^\n]*\[--file <path>\] <project-id>/, r.stdout + r.stderr);
});

test('kosmos#9829: the Windows CLI prints it when post is given no project', async () => {
  const out = []; const err = [];
  const code = await wincli.main(['post'], { env: {}, out: (x) => out.push(x), err: (x) => err.push(x) });
  assert.notEqual(code, 0, 'post with no project is a usage error on Windows too (review 3)');
  assert.match(out.join('\n') + err.join('\n'), /Usage: kosmos post [^\n]*\[--file <path>\] <project-id>/, out.join('\n') + err.join('\n'));
});
