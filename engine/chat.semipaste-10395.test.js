'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10395: tmux drops a semicolon that ENDS an argument (its command separator), so a pasted line whose 256th,
 * 512th ... byte was a semicolon reached the input box one character short. The board then did not know its own line,
 * did not press Enter, and the line was never delivered. The paste now writes a chunk's final semicolon escaped
 * (chat.js bufferArg).
 *
 * Two halves. The steps half reads the arguments the paste hands to tmux. The real half asks a tmux server of this
 * test's own what set-buffer stores, with a control that shows the loss on the unescaped argument, so the fix is not
 * judged against a guess about tmux.
 *
 * The private server: every call is `tmux -S <socket in this test's own folder> ...` with TMUX removed from the
 * environment, and it is ended by killServerAt (test-support/tmux-kill.js), which refuses the machine's own socket.
 *
 *   node --test engine/chat.semipaste-10395.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const chat = require('./chat');
const { killServerAt } = require('../test-support/tmux-kill');
const SKIP_NO_TMUX = require('../test-support/skip-on-win32').skipOnWin32('it asks a real tmux server of its own, and Kosmos runs no tmux on Windows');

const { pasteWire, bufferArg } = chat._pasteForTest;
const TMUX_BIN = process.env.AGENT_WORKFORCE_TMUX_BIN || 'tmux';

// What tmux stores for an argument, by the rule measured on 3.6a: a final `\;` is a semicolon, a final bare `;` is dropped.
// A MODEL, not tmux: the steps tests use it, and only the real-tmux test at the end shows the model is tmux's rule.
const stored = (arg) => (arg.endsWith('\\;') ? arg.slice(0, -2) + ';' : arg.endsWith(';') ? arg.slice(0, -1) : arg);

// The set-buffer data arguments of one paste, in order, through the scripted runner.
function pastedArgs(wire) {
  const args = [];
  chat.setRunner((argv) => {
    if (argv[0] === 'set-buffer') args.push(argv[argv.length - 1]);
    return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
  });
  try { assert.equal(pasteWire('s:0.0', wire).status, 0); } finally { chat.setRunner(null); }
  return args;
}

test('kosmos#10395: only a chunk\'s final semicolon is escaped, and nothing else is touched', () => {
  assert.equal(bufferArg('abc;'), 'abc\\;');
  assert.equal(bufferArg(';'), '\\;');
  assert.equal(bufferArg('a\\;'), 'a\\\\;', 'a backslash already before it is kept: tmux stores a\\\\; as a\\;');
  assert.equal(bufferArg('a;;'), 'a;\\;');
  for (const same of ['abc', 'a;b', 'abc; ', '; abc', 'a\\', '-n x', 'abc\n', '']) assert.equal(bufferArg(same), same, JSON.stringify(same));
});

test('kosmos#10395: a line whose 256th byte is a semicolon reaches tmux whole (it lost that semicolon)', () => {
  // The shape of the line that was lost: a multi-byte header, and a semicolon as the last byte of the first chunk.
  const head = '[message from a colleague · m1 · note] ';
  const fill = 'x'.repeat(255 - Buffer.byteLength(head));
  const wire = head + fill + '; and the rest of the line, which is the second chunk.';
  assert.equal(Buffer.byteLength(wire.slice(0, wire.indexOf(';') + 1)), 256, 'the fixture puts the semicolon at byte 256');
  const args = pastedArgs(wire);
  assert.equal(args.length, 2);
  assert.ok(args[0].endsWith('\\;'), 'the first chunk ends in an escaped semicolon');
  assert.equal(args.map(stored).join(''), wire, 'what tmux stores, chunk by chunk, is the line');
  // CONTROL: the same line, unescaped, is one character short by the same rule (what the board logged: wire N, box N-1).
  assert.equal(args.map((a, i) => stored(i === 0 ? a.slice(0, -2) + ';' : a)).join('').length, wire.length - 1);
  // A line that ENDS in a semicolon (one chunk) and one with no semicolon at a chunk end.
  assert.deepEqual(pastedArgs('done;'), ['done\\;']);
  const plain = 'word '.repeat(150).trim();
  assert.equal(pastedArgs(plain).join(''), plain, 'CONTROL: a line with no semicolon at a chunk end is handed over unchanged');
});

test('kosmos#10395: a real tmux stores every chunk whole when it is written through bufferArg', { skip: SKIP_NO_TMUX }, (t) => {
  const dir = fs.mkdtempSync(path.join('/tmp', 'ksemi-'));   // short: a socket path has a length limit
  const sock = path.join(dir, 's');
  const env = { ...process.env, LANG: 'en_US.UTF-8', LC_ALL: 'en_US.UTF-8' };
  delete env.TMUX;   // a run from inside tmux must never reach the caller's server
  delete env.TMUX_TMPDIR;
  const tmux = (...args) => execFileSync(TMUX_BIN, ['-S', sock, ...args], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  // The folder is removed only after the server is ended: a kill that is refused or fails reaches the run as an error,
  // and the socket stays where it can be found. (No socket there: killServerAt does nothing and answers null.)
  t.after(() => { killServerAt(TMUX_BIN, sock, { env, stdio: 'ignore' }); fs.rmSync(dir, { recursive: true, force: true }); });
  try { tmux('-f', '/dev/null', 'new-session', '-d', '-s', 'semi10395', 'sleep 600'); } catch (e) {
    if (e && e.code === 'ENOENT') assert.fail('this test needs tmux installed (' + TMUX_BIN + ' was not found)');
    throw e;
  }
  const keep = (arg) => { tmux('set-buffer', '-b', 'k', '--', arg); const out = tmux('show-buffer', '-b', 'k'); tmux('delete-buffer', '-b', 'k'); return out; };
  // CONTROL: the loss is real on this tmux. If a later tmux stops dropping it, this says so and the escape can go.
  assert.equal(keep('abc;'), 'abc', 'CONTROL: tmux drops a semicolon that ends an argument');
  for (const chunk of ['abc;', 'a\\;', 'a\\\\;', 'a\\;;', 'a;;', ';', 'abc', 'a;b', 'abc; ', 'a\\', 'a\\\\', '-n x', '-n x;', 'a\nb;', '·;', 'x'.repeat(255) + ';',
    // Review 1, measured there too: nothing else is special after `--`.
    '{', '}', '#{pane_id}', '~', '${HOME}', '%1']) {
    assert.equal(keep(bufferArg(chunk)), chunk, 'stored whole: ' + JSON.stringify(chunk.slice(0, 12)));
  }
});
