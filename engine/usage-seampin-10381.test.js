'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10381: the day usage cursor kept a 64-byte VIEW of each transcript it read (`subarray`), and a view keeps its
 * whole parent buffer alive, so every transcript read in a fresh cursor stayed in memory whole until the board
 * restarted. On the fleet Mac (8 config roots sharing the projects) that was 6.7 GiB of Buffers. These tests read a
 * 24 MB transcript and check that the Buffers left after a collection are nowhere near its size.
 *   node --test engine/usage-seampin-10381.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const v8 = require('node:v8');
const vm = require('node:vm');

const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'usage-seampin-10381-'));
process.on('exit', () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });
process.env.AGENT_WORKFORCE_DATA = nodePath.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = nodePath.join(SANDBOX, 'claude');
process.env.AGENT_WORKFORCE_HOME = nodePath.join(SANDBOX, 'home');
for (const v of ['CODEX_HOME', 'AGENT_WORKFORCE_CODEX_HOME', 'GEMINI_CLI_HOME', 'AGENT_WORKFORCE_GEMINI_HOME', 'GROK_HOME', 'AGENT_WORKFORCE_GROK_HOME']) delete process.env[v];
fs.mkdirSync(process.env.AGENT_WORKFORCE_DATA, { recursive: true });

const usage = require('./usage');
const ROOT = process.env.AGENT_WORKFORCE_CONFIG_ROOT;
const DAY = '2026-10-05';
const MIB = 1024 * 1024;

v8.setFlagsFromString('--expose-gc');
const gc = vm.runInNewContext('gc');
const buffersMiB = () => { gc(); gc(); return process.memoryUsage().arrayBuffers / MIB; };

const filler = 'x'.repeat(12 * 1024);
const row = (i) => JSON.stringify({ timestamp: DAY + 'T10:00:00.000Z', note: filler, message: { id: 'r' + i, model: 'm', usage: { output_tokens: 1, input_tokens: 1 } } }) + '\n';

function writeTranscript(rel, rows) {
  const file = nodePath.join(ROOT, 'projects', rel);
  fs.mkdirSync(nodePath.dirname(file), { recursive: true });
  const fd = fs.openSync(file, 'w');
  fs.writeSync(fd, JSON.stringify({ type: 'user', cwd: '/w/a', timestamp: DAY + 'T01:00:00.000Z' }) + '\n');
  for (let i = 0; i < rows; i++) fs.writeSync(fd, row(i));
  fs.closeSync(fd);
  return fs.statSync(file).size / MIB;
}

test('#10381: a cursor read keeps no buffer the size of the transcript it read', async () => {
  usage.resetDayCursor();
  const sizeMiB = writeTranscript('p/a.jsonl', 2000);
  assert.ok(sizeMiB > 20, 'precondition: the transcript is large, ' + sizeMiB.toFixed(1) + ' MiB');
  const before = buffersMiB();
  const got = await usage.scanDayCursor(DAY);
  assert.equal(got.days[DAY].m.output_tokens, 2000, 'precondition: the cursor read every row');
  assert.equal(usage.lastDayCursorRun.rebuilt, true, 'precondition: a fresh cursor, which reads the whole file');
  const kept = buffersMiB() - before;
  assert.ok(kept < 4, 'the cursor still holds ' + kept.toFixed(1) + ' MiB of Buffers after reading a ' + sizeMiB.toFixed(1) + ' MiB transcript');
});

test('#10381: a large append read in place keeps no buffer its size either (runs after the first test)', async () => {
  // In place, the seam came from a buffer of the seam plus the appended bytes, so an append bigger than the limit
  // is what the old line would pin here (an ordinary small append would pass either way).
  // One small append first, so whatever the first read left pinned is replaced before the baseline is taken (with
  // the old line, that baseline would otherwise already count the 24 MiB pin and the large append would read as a fall).
  fs.appendFileSync(nodePath.join(ROOT, 'projects', 'p/a.jsonl'), row(2000));
  await usage.scanDayCursor(DAY);
  const before = buffersMiB();
  const fd = fs.openSync(nodePath.join(ROOT, 'projects', 'p/a.jsonl'), 'a');
  for (let i = 2001; i < 2600; i++) fs.writeSync(fd, row(i));
  fs.closeSync(fd);
  const got = await usage.scanDayCursor(DAY);
  assert.equal(got.days[DAY].m.output_tokens, 2600);
  assert.equal(usage.lastDayCursorRun.rebuilt, false, 'precondition: an append is read in place');
  assert.ok(usage.lastDayCursorRun.bytesConsumed > 6 * MIB, 'precondition: the append is large');
  const kept = buffersMiB() - before;
  assert.ok(kept < 4, 'a large append kept ' + kept.toFixed(1) + ' MiB of Buffers');
});

test('#10381: every stored seam in the engine is a copy (the codexsession and messages seams have the same shape)', () => {
  const dir = __dirname;
  let seen = 0;
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.js') && !n.endsWith('.test.js'))) {
    for (const line of fs.readFileSync(nodePath.join(dir, f), 'utf8').split('\n')) {
      if (!/\.seam = Buffer\.concat\(/.test(line) && !/\.seam = Buffer\.from\(Buffer\.concat\(/.test(line)) continue;
      seen += 1;
      assert.match(line, /\.seam = Buffer\.from\(Buffer\.concat\(/, f + ': a seam kept as a view pins its whole parent: ' + line.trim());
    }
  }
  assert.equal(seen, 3, 'precondition: the three seams (usage, codexsession, messages) were found');
});
