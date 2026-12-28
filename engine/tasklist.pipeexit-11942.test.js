'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11942: engine/tasklist.js run as a command (install/kosmos prints `task list --all`, the compact lists, `task
 * show` and `task files` that way) wrote its lines and then called process.exit(). On a Mac pipe, everything past 64 KB
 * was dropped with exit 0. Each verb now ends by process.exitCode, through one finish(); a reader that stops early ends
 * it quietly. These run the verbs through a real pipe (spawn), the shape that lost the bytes.
 *
 *   node --test engine/tasklist.pipeexit-11942.test.js
 */
const path = require('node:path');
const { spawn } = require('node:child_process');
const test = require('node:test');
const assert = require('node:assert/strict');

const MODULE = path.join(__dirname, 'tasklist.js');
const ROWS = 2000;
const rows = (extra) => {
  const out = [];
  for (let i = 1; i <= ROWS; i++) out.push({ projectId: 'web', number: i, sentence: 'A task with a long enough title to fill the pipe ' + i, ...extra });
  return out;
};

/** Runs a verb with `input` on stdin; with stopAfterFirst, the reader closes after the first chunk, as `| head -1`. */
function run(args, input, stopAfterFirst = false) {
  return new Promise((resolve) => {
    const c = spawn(process.execPath, [MODULE, ...args], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    c.stdout.on('data', (d) => { out += d; if (stopAfterFirst) c.stdout.destroy(); });
    c.stderr.on('data', (d) => { err += d; });
    c.stdin.on('error', () => { /* the verb may stop reading first */ });
    c.stdin.end(input);
    c.on('close', (code) => resolve({ code, out, err }));
  });
}

const CASES = [
  ['across', ['across', 'open', ''], { all: true, listState: 'open', count: ROWS, tasks: rows() }],
  ['compact', ['compact', 'open', 'web'], { listState: 'open', count: ROWS, tasks: rows() }],
];

for (const [name, args, body] of CASES) {
  test(name + ': a list far past 64 KB arrives whole through a pipe', async () => {
    const r = await run(args, JSON.stringify(body));
    assert.equal(r.code, 0, r.err);
    assert.ok(Buffer.byteLength(r.out) > 100000, 'only ' + Buffer.byteLength(r.out) + ' bytes arrived');
    const lines = r.out.trimEnd().split('\n');
    assert.ok(lines.some((l) => l.includes('#' + ROWS + ' ')), 'the last task is missing');
    assert.ok(/^\d+ open tasks? /.test(lines.find((l) => /^\d+ open task/.test(l)) || ''), 'the count line is missing');
  });
  test(name + ': a reader that stops after the first chunk ends it quietly', async () => {
    const r = await run(args, JSON.stringify(body), true);
    assert.equal(r.err, '', 'stderr');
    assert.equal(r.code, 0);
  });
}

test('a refusal still exits 1 on stderr, through the same exit', async () => {
  const r = await run(['across', 'open', ''], JSON.stringify({ listState: 'open', count: 0, tasks: [] }));
  assert.equal(r.code, 1);
  assert.equal(r.out, '');
  assert.match(r.err, /older than --all/);
  const u = await run(['nothing-such'], '{}');
  assert.equal(u.code, 1);
  assert.match(u.err, /could not print that list compactly/);
});
