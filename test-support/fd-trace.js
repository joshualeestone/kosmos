'use strict';
/* kosmos#9448: which node child of a CLI command died in libuv's `Assertion failed: (fd > STDERR_FILENO), function
   uv__close`, and whether one of its fds 0 to 2 had moved by then (kosmos#5576's cause). Two uses:
   - as a preload (NODE_OPTIONS --require, with KOSMOS_FD_TRACE=<file>): each node child writes its argv's head and
     fds 0 to 2 as type@inode, at its start, around every stream destroy of fd 0 to 2, at process.exit and at exit. To its
     own FILE, never stdout or stderr: the tests assert on those. It touches no stream, so it changes no order.
   - from a test: traced(env, dir) gives the env and the file; report(file, out) is the trace's text only when the
     output shows the abort, else ''. */
const fs = require('node:fs');
const path = require('node:path');
const ABORT = /Assertion failed: \(fd > STDERR_FILENO\)/;

function at(n) {
  try {
    const s = fs.fstatSync(n);
    return (s.isFIFO() ? 'fifo' : s.isFile() ? 'file' : s.isSocket() ? 'sock' : s.isCharacterDevice() ? 'chr' : 'other') + '@' + s.ino;
  } catch (e) { return String((e && e.code) || 'unknown'); }
}
const line = (step) => 'fd-trace ' + process.pid + ' ' + step + ' | ' + [0, 1, 2].map((n) => n + ':' + at(n)).join(' ') + '\n';

function traced(env, dir) {
  const file = path.join(dir, 'fd-trace-' + process.pid + '-' + Math.random().toString(16).slice(2) + '.log');
  return { file, env: { ...env, KOSMOS_FD_TRACE: file, NODE_OPTIONS: ((env.NODE_OPTIONS || '') + ' --require ' + JSON.stringify(__filename)).trim() } };
}
function report(file, out) {
  if (!ABORT.test(String(out))) return '';
  try { return '\n--- kosmos#9448 fd trace ---\n' + fs.readFileSync(file, 'utf8'); } catch (e) { return '\n--- kosmos#9448 fd trace: none (' + e.code + ') ---\n'; }
}

const FILE = process.env.KOSMOS_FD_TRACE;
if (FILE && module.parent && module.parent.id === 'internal/preload') {   // as a preload only, never when a test requires it
  const put = (step) => { try { fs.appendFileSync(FILE, line(step)); } catch { /* a trace never fails the command */ } };
  const i = process.execArgv.indexOf('-e');
  put('start ' + JSON.stringify(String(i >= 0 ? process.execArgv[i + 1] : process.argv[1] || '').trim().slice(0, 70)));
  const { Readable, Writable, Duplex } = require('node:stream');
  for (const C of [Readable, Writable, Duplex]) {   // Duplex has its own destroy, the one a pipe's or socket's stdin uses
    if (!Object.prototype.hasOwnProperty.call(C.prototype, 'destroy')) continue;
    const was = C.prototype.destroy;
    C.prototype.destroy = function (...a) {
      const fd = this.fd !== undefined && this.fd !== null ? this.fd : this._handle ? this._handle.fd : null;
      const low = fd === 0 || fd === 1 || fd === 2;
      if (low) put('before destroy of fd ' + fd);
      const r = was.apply(this, a);
      if (low) put('after destroy of fd ' + fd);
      return r;
    };
  }
  const exit = process.exit;
  process.exit = function (...a) { put('process.exit'); return exit.apply(process, a); };
  process.on('exit', () => put('exit'));
}

module.exports = { traced, report, ABORT };
