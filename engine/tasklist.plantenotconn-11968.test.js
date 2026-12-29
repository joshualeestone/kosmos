'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits
/* kosmos#11968: the tasklist verbs end quietly when stdout fails because the reader left (EPIPE, and ENOTCONN on a Mac,
   kosmos#11937). The ENOTCONN half was proven only by a race (1 run in 24 under load), and a race can simply fail to come
   up. This plants each code straight onto stdout in a real `node engine/tasklist.js` run, so every branch runs once,
   with no luck involved. The control: an unrelated code (EIO) must still throw, so the handler cannot have learned to
   swallow every error. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const TASKLIST = path.join(__dirname, 'tasklist.js');

/* compact built with a board answer it accepts: the verb's own exit is 0 with nothing on stderr, so the planted error
   alone decides the exit (an rc 1 answer would let the EIO control pass on the verb's exit code). */
/* Runs after tasklist.js has installed its handler and printed (the main block is synchronous; setImmediate is the
   next turn of the loop). The marker on stderr proves the planted error was really emitted. */
const PRELOAD = [
  "const code = process.env.PLANT_CODE;",
  "setImmediate(() => {",
  "  process.stderr.write('PLANTED ' + code + '\\n');",
  "  process.stdout.emit('error', Object.assign(new Error('write ' + code), { code, syscall: 'write' }));",
  "});",
].join('\n');

function runPlanted(code) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plant-11968-'));
  try {
    const preload = path.join(dir, 'plant.js');
    fs.writeFileSync(preload, PRELOAD);
    const r = spawnSync(process.execPath, ['--require', preload, TASKLIST, 'compact', 'built', 'p'], {
      input: JSON.stringify({ tasks: [], listState: 'built' }),
      env: { ...process.env, PLANT_CODE: code },
      encoding: 'utf8',
      timeout: 20000,
    });
    if (r.error) throw r.error;
    if (typeof r.status !== 'number') throw new Error('no exit status for ' + code + ' (signal ' + r.signal + ')');
    return r;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

for (const code of ['ENOTCONN', 'EPIPE']) {
  test('kosmos#11968: a planted ' + code + ' on stdout is a quiet exit 0 (the reader left)', () => {
    const r = runPlanted(code);
    assert.match(r.stdout, /0 built tasks in p\./, 'the verb reached its success path, so its own exit was 0; stderr: ' + r.stderr);
    assert.match(r.stderr, new RegExp('PLANTED ' + code), 'the planted error must actually have been emitted');
    assert.strictEqual(r.status, 0, code + ' must end quietly; stderr: ' + r.stderr);
    assert.doesNotMatch(r.stderr, /Error: write|Unhandled 'error'|\n\s+at /, 'no stack trace for ' + code);
  });
}

test('kosmos#11968 control: an unrelated stdout error (EIO) still throws', () => {
  const r = runPlanted('EIO');
  assert.match(r.stdout, /0 built tasks in p\./, 'the verb reached its success path, so only EIO can make the exit non-zero; stderr: ' + r.stderr);
  assert.match(r.stderr, /PLANTED EIO/, 'the planted error must actually have been emitted');
  assert.notStrictEqual(r.status, 0, 'EIO is not a reader leaving; it must not exit 0');
  assert.match(r.stderr, /write EIO/, 'the EIO error is reported');
});
