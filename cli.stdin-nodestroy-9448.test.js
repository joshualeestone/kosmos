'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9448: install/kosmos never destroys its stdin. Measured on a hosted Mac: node 26.12.0 closes descriptor 0 when a stdin
 * that is a file is destroyed, and 8 of 6,000 runs of this reader then aborted ("fd > STDERR_FILENO", uv__close); with pause
 * alone 0 of 6,000, and node 26.8.1 0 of 6,000 either way. cli.community-quiet-stdin-8905 and the feedback ones prove the
 * reader still ends on a quiet pipe nobody closes, which is what destroy() was for. kosmos#10649 added a third reader,
 * _read_piped_message's (post, msg, reply --stdin), which pauses and lets go the same way.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('#9448: no reader in install/kosmos destroys or closes its own stdin', () => {
  const src = fs.readFileSync(path.join(__dirname, 'install', 'kosmos'), 'utf8');
  assert.equal((src.match(/const input = process\.stdin/g) || []).length >= 2, true, 'the readers are not where this looks');
  assert.deepEqual(src.match(/(input|stdin)\s*\??\.?\s*(?:\[\s*["']destroy["']\s*\]|destroy)\s*(?:\?\.)?\s*\(/g) || [], []);
  assert.deepEqual(src.match(/closeSync\s*\(\s*0\s*\)/g) || [], []);
  assert.equal((src.match(/input\.pause\(\); if \(typeof input\.unref === "function"\) input\.unref\(\);/g) || []).length, 3, 'all three readers pause and let go (kosmos#10649 added the --stdin message reader)');
});
