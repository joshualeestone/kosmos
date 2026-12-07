'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10381, the two sibling seams: engine/codexsession.js (a Codex rollout's cache, kept per file with no
 * eviction) and engine/messages.js (the messages.jsonl tail reader) each kept their seam as a `.slice()` of a fresh
 * concat, and a Buffer slice is a view that keeps the whole read alive. usage-seampin-10381.test.js pins their source
 * text; these read a large file through each one's real entry point and check what is left after a collection.
 *   node --test engine/seampin-siblings-10381.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const v8 = require('node:v8');
const vm = require('node:vm');

const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'seampin-siblings-10381-'));
process.on('exit', () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });
process.env.AGENT_WORKFORCE_DATA = nodePath.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = nodePath.join(SANDBOX, 'claude');
process.env.AGENT_WORKFORCE_HOME = nodePath.join(SANDBOX, 'home');
for (const v of ['CODEX_HOME', 'AGENT_WORKFORCE_CODEX_HOME', 'GEMINI_CLI_HOME', 'AGENT_WORKFORCE_GEMINI_HOME', 'GROK_HOME', 'AGENT_WORKFORCE_GROK_HOME']) delete process.env[v];
fs.mkdirSync(process.env.AGENT_WORKFORCE_DATA, { recursive: true });

const MIB = 1024 * 1024;
v8.setFlagsFromString('--expose-gc');
const gc = vm.runInNewContext('gc');
const buffersMiB = () => { gc(); gc(); return process.memoryUsage().arrayBuffers / MIB; };
const filler = 'x'.repeat(12 * 1024);

function writeLines(file, first, count, line) {
  fs.mkdirSync(nodePath.dirname(file), { recursive: true });
  const fd = fs.openSync(file, 'w');
  if (first) fs.writeSync(fd, first);
  for (let i = 0; i < count; i++) fs.writeSync(fd, line(i));
  fs.closeSync(fd);
  return fs.statSync(file).size / MIB;
}

test('#10381: reading a large Codex rollout keeps no buffer its size (codexsession.js seam)', () => {
  const codex = require('./codexsession');
  codex._resetForTests();
  const home = nodePath.join(SANDBOX, 'codex-home');
  const cwd = fs.mkdtempSync(nodePath.join(SANDBOX, 'cx-cwd-'));
  const file = nodePath.join(home, 'sessions', '2026', '10', '02', 'rollout-2026-10-02T09-00-00-aaaaaaaa.jsonl');
  const meta = JSON.stringify({ type: 'session_meta', payload: { cwd, session_id: 's1', model_provider: 'openai', cli_version: '1.2.3' } }) + '\n';
  const sizeMiB = writeLines(file, meta, 2000, (i) => JSON.stringify({ type: 'response_item', timestamp: '2026-10-02T09:00:03Z', payload: { n: i, note: filler } }) + '\n');
  assert.ok(sizeMiB > 20, 'precondition: the rollout is large, ' + sizeMiB.toFixed(1) + ' MiB');
  const before = buffersMiB();
  const got = codex.read(cwd, home);
  assert.equal(got.found, true, 'precondition: the rollout was found and read');
  assert.equal(got.messages, 2000, 'precondition: every row was read');
  const kept = buffersMiB() - before;
  assert.ok(kept < 4, 'the Codex cache still holds ' + kept.toFixed(1) + ' MiB of Buffers after reading a ' + sizeMiB.toFixed(1) + ' MiB rollout');
  codex._resetForTests();
});

test('#10381: reading a large messages.jsonl keeps no buffer its size (messages.js seam)', () => {
  const messages = require('./messages');
  const store = require('./store');
  const log = nodePath.join(store.ROOT, 'messages.jsonl');
  const sizeMiB = writeLines(log, '', 2000, (i) => JSON.stringify({ id: 'm' + i, project: 'p', from: 'a', at: '2026-10-02T09:00:00.000Z', text: filler }) + '\n');
  assert.ok(sizeMiB > 20, 'precondition: the log is large, ' + sizeMiB.toFixed(1) + ' MiB');
  const before = buffersMiB();
  messages.unreadAll();
  const kept = buffersMiB() - before;
  // Measured first, then this precondition: list() reads through the same cache, so it proves the log was read (a
  // drifted path would read nothing, hold nothing, and pass) without adding to the number above.
  assert.equal(messages.list().length, 2000, 'precondition: every row of the log was read');
  assert.ok(kept < 4, 'the messages reader still holds ' + kept.toFixed(1) + ' MiB of Buffers after reading a ' + sizeMiB.toFixed(1) + ' MiB log');
});
