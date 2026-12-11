'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10748: every TCP server a test starts names its host, so it listens on loopback, never on all addresses.
 *
 * Why it matters: on Windows, a program that listens on all addresses (Node does that when `listen` is given a port and
 * no host) makes Windows ask "allow Node.js to communicate on networks?", and the answer is kept as a firewall rule for
 * that node.exe. A Windows development box runs this suite with Kosmos's own node.exe, so one host-less test stub was
 * enough to raise that question there. The product itself listens on loopback or named pipes only; this keeps the
 * tests the same.
 *
 * What counts as host-less TCP (each found per line, so a listen inside a string, like a stub's source, counts too):
 *   - listen(<number or a name containing "port">) with no host before the callback: listen(0), listen(port, cb),
 *     listen(0, () => ...), listen(port, resolve);
 *   - listen({ ... port ... }) with no host key;
 *   - createServer(...).listen() with no arguments (a random port on all addresses).
 * Not TCP, so allowed: a named pipe or socket path (listen(addr), listen(at, res), listen('\\\\.\\pipe\\x')), and a
 * helper's own .listen() (board.listen()), whose inside is scanned where it is written.
 *
 * Which files: the ones the suite runs, `*.test.js` and `engine/*.test.js`, and the helpers they load, test-support/*.js.
 *
 *   node --test test-support.listen-host-10748.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = __dirname;
// A second argument by one of these names is the callback, not a host.
const CALLBACKS = new Set(['resolve', 'res', 'r', 'done', 'cb', 'callback', 'next', 'ok', 'ready', 'onListening']);

/** The text of each `.listen(` call's arguments on a line, with balanced brackets. */
function listenCalls(line) {
  const out = [];
  const re = /\.listen\(/g;
  let m;
  while ((m = re.exec(line))) {
    let depth = 1;
    let i = m.index + m[0].length;
    const start = i;
    for (; i < line.length && depth > 0; i++) {
      if ('([{'.includes(line[i])) depth++;
      else if (')]}'.includes(line[i])) depth--;
    }
    out.push({ before: line.slice(0, m.index), args: line.slice(start, depth === 0 ? i - 1 : i) });
  }
  return out;
}

/** Split an argument list at top-level commas. */
function splitArgs(args) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (const ch of args) {
    if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch)) depth--;
    if (ch === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

const isPortLike = (a) => /^\d+$/.test(a) || /^[\w.]*port[\w.]*$/i.test(a);
const isCallback = (a) => /^(\(|async\b|function\b)/.test(a) || /=>/.test(a) || CALLBACKS.has(a);

/** Why one listen call is host-less TCP, or null when it names a host or is not TCP. */
function hostless(call) {
  const args = splitArgs(call.args);
  if (args.length === 0) return /createServer\([^]*\)\s*$/.test(call.before) ? 'createServer().listen() with no arguments' : null;
  const first = args[0];
  if (first.startsWith('{')) {
    return /\bport\b/.test(first) && !/\bhost\b/.test(first) ? 'an options object with a port and no host' : null;
  }
  if (!isPortLike(first)) return null;   // a pipe or socket path, or something that is not a port
  const second = args[1];
  if (second === undefined || isCallback(second)) return 'a port and no host';
  return null;   // a host given: a string, or a variable holding one
}

/** Every host-less TCP listen in a file's text, as { line, why, text }. */
function scan(text) {
  const found = [];
  text.split('\n').forEach((line, i) => {
    for (const call of listenCalls(line)) {
      const why = hostless(call);
      if (why) found.push({ line: i + 1, why, text: line.trim().slice(0, 140) });
    }
  });
  return found;
}

// Files not scanned, each with its reason. Adding one needs a reason as good.
const EXEMPT = new Map([
  ['test-support.listen-host-10748.test.js', 'this guard itself: its header and its planted controls spell out the listens it finds'],
]);

function suiteFiles() {
  const files = [];
  for (const f of fs.readdirSync(ROOT)) if (f.endsWith('.test.js')) files.push(f);
  for (const f of fs.readdirSync(path.join(ROOT, 'engine'))) if (f.endsWith('.test.js')) files.push('engine/' + f);
  for (const f of fs.readdirSync(path.join(ROOT, 'test-support'))) if (f.endsWith('.js')) files.push('test-support/' + f);
  return files.filter((f) => !EXEMPT.has(f)).sort();
}

test('#10748 CONTROL: host-less TCP listens are found, including the old winleak stub', () => {
  const bad = [
    "const STUB = \"require('node:http').createServer().listen(0); setInterval(() => {}, 1000);\\n\";",
    'server.listen(0, () => { done(); });',
    'await new Promise((res) => srv.listen(port, res));',
    's.listen({ port: 0 }, cb);',
    'http.createServer(handler).listen();',
  ];
  for (const line of bad) assert.equal(scan(line).length, 1, 'not found: ' + line);
});

test('#10748 CONTROL: a listen that names its host, a pipe, or a helper is not flagged', () => {
  const good = [
    "server.listen(0, '127.0.0.1', () => resolve());",
    'server.listen(port, host, () => resolve());',
    "s.listen({ port: 0, host: '127.0.0.1' }, cb);",
    'await new Promise((res) => srv.listen(addr, res));',
    "server.listen('\\\\\\\\.\\\\pipe\\\\kosmos-x');",
    'await b.listen();',
    'server.listen(at, resolve);',
  ];
  for (const line of good) assert.deepEqual(scan(line), [], 'flagged: ' + line);
});

test('#10748: no test or test-support file starts a TCP server on all addresses', () => {
  const files = suiteFiles();
  assert.ok(files.length > 100, 'control: the file list is the suite (' + files.length + ' files)');
  assert.ok(files.includes('tools.run-tests-winleak-9278.test.js'), 'control: the file that held the stub is scanned');
  const found = [];
  for (const f of files) for (const hit of scan(fs.readFileSync(path.join(ROOT, f), 'utf8'))) found.push(f + ':' + hit.line + ' (' + hit.why + '): ' + hit.text);
  assert.deepEqual(found, [], 'name the host (127.0.0.1) in each:\n' + found.join('\n'));
});
