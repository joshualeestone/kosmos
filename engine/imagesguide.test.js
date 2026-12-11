'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10695: `kosmos images --how` prints engine/imagesguide.js guideText on both CLIs, as `kosmos agent --how` does
 * (engine/agentguide.test.js, which this mirrors), and every agent's instructions say when to read it.
 *
 *   node --test engine/imagesguide.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { skipOnWin32 } = require('../test-support/skip-on-win32');
const guide = require('./imagesguide');

test('kosmos#10695: install/kosmos prints the images guide, bare and with --how, with no board', { skip: skipOnWin32('install/kosmos is the Mac and Linux CLI, a bash script run by its shebang') }, () => {
  const root = path.join(__dirname, '..');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'images-how-'));
  const env = { PATH: process.env.PATH, HOME: tmp, TMPDIR: tmp, KOSMOS_HOME: root, AGENT_WORKFORCE_DATA: path.join(tmp, 'data'), KOSMOS_PORT: '9' };
  const run = (args) => spawnSync(path.join(root, 'install', 'kosmos'), args, { env, encoding: 'utf8', timeout: 30000 });
  try {
    for (const args of [['images', '--how'], ['images']]) {
      const r = run(args);
      assert.equal(r.status, 0, args.join(' ') + ': ' + r.stderr + r.stdout.slice(0, 300));
      assert.equal(r.stdout, guide.guideText() + '\n');
    }
    for (const args of [['images', '--how', 'more'], ['images', 'edit'], ['images', '']]) {
      const r = run(args);
      assert.equal(r.status, 2, JSON.stringify(args));
      assert.match(r.stderr + r.stdout, /Usage: kosmos images --how/);
    }
    const help = run(['images', '--help']);
    assert.equal(help.status, 0);
    assert.match(help.stdout, /Usage: kosmos images --how/);
    assert.ok(!help.stdout.includes('Look at your own tools first'), '--help printed the guide');
    assert.match(run(['help']).stdout, /kosmos images +how to make or change a picture/);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('kosmos#10695: the Windows CLI prints the same guide, the same refusal and the same help line', async () => {
  const cli = require('../tools/windows/kosmos-cli');
  const run = async (args) => { const out = []; const status = await cli.main(args, { env: {}, out: (x) => out.push(x), err: (x) => out.push(x) }); return { status, text: out.join('\n') }; };
  for (const args of [['images', '--how'], ['images']]) assert.deepEqual(await run(args), { status: 0, text: guide.guideText() });
  for (const args of [['images', '--how', 'more'], ['images', 'edit'], ['images', '']]) {
    const r = await run(args);
    assert.equal(r.status, 2, JSON.stringify(args));
    assert.match(r.text, /Usage: kosmos images --how/);
  }
  const help = await run(['images', '--help']);
  assert.equal(help.status, 0);
  assert.match(help.text, /Usage: kosmos images --how/);
  assert.ok(!help.text.includes('Look at your own tools first'), '--help printed the guide');
  assert.match((await run(['help'])).text, /kosmos images +how to make or change a picture/);
});

test('kosmos#10695: the guide says where to look, asks before a picture is sent, and never ends in a hand-made fake', () => {
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, 'imagesguide.js'), 'utf8'), /require\(/);
  const g = guide.guideText();
  const flat = g.replace(/\s+/g, ' ');
  assert.match(flat, /Ask the person first, unless they already agreed for this picture:\*\* say which company the picture will be sent to/);
  assert.ok(flat.indexOf('Ask the person first') < flat.indexOf('codex exec'), 'the command comes before the question');
  // `-i` takes several files, so the `--` ends them. The request comes from a file on stdin: in the command, a shell can
  // change it, and Codex can wait on an open stdin forever.
  assert.match(g, /^    codex exec --skip-git-repo-check --ephemeral -s workspace-write -C "<folder>" -i "<picture>" -- - < "<request file>"$/m);
  assert.match(g, /^    Get-Content -Raw "<request file>" \| codex exec --skip-git-repo-check --ephemeral -s workspace-write -C "<folder>" -i "<picture>" -- -$/m);
  assert.match(flat, /Make a new, empty folder for <folder>: Codex can change anything in the folder you give it/);
  assert.match(flat, /ask them first whether they have an image tool/);
  assert.match(flat, /never sign it in yourself/);
  assert.match(flat, /If it is smaller, say so\./);
  assert.match(flat, /Do not install image software/);
  assert.match(flat, /sips -s format jpeg "photo\.heic" --out "photo\.jpg"/);
  assert.doesNotMatch(g, /\u2014|&mdash;|&#8212;|&#x2014;/i, 'an em dash in the guide');
});

test('kosmos#10695: every agent\'s instructions say when to read it, and do not carry it', () => {
  const block = require('./connections').blockBody();
  assert.match(block.replace(/\s+/g, ' '), /Asked to make or change a picture\? Run `kosmos images --how` first\./);
  assert.ok(!block.includes('codex exec'), 'the guide is in the standing instructions');
});
