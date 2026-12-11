'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10748: every TCP server our test and tooling code starts names a host, and never one that means all addresses.
 *
 * Why it matters: on Windows, a program that listens past loopback makes Windows ask "allow Node.js to communicate on
 * networks?", and the answer is kept as a firewall rule for that node.exe. The easy slip is the one Node makes by
 * default: `listen` with a port and no host listens on ALL addresses. A Windows development box runs this code with
 * Kosmos's own node.exe, so one host-less stub was enough to raise that question there. The product itself listens on
 * loopback or named pipes only.
 *
 * What this guard does NOT claim (review 3): "names a host" is not "binds loopback". Two Windows-only tests listen on
 * this PC's own LAN address on purpose, to measure real behaviour (engine/win32uninstall.realboard.test.js, ownAddress()
 * into listenOn(); engine/win32relocate.test.js round 6, listenerOn(address) over non-internal interfaces). They may
 * raise the prompt once, by design. What the guard stops is the accidental all-addresses listen.
 *
 * What counts as host-less TCP (each found per line, so a listen inside a string, like a stub's source, counts too):
 *   - listen(<number or a name containing "port">, <second>) where <second> is not a host: missing, a callback by any
 *     name, or anything but a string literal or an expression whose last name segment is a host's name (host, HOST,
 *     bindHost(), opts.address, ip). Fail closed: an unrecognised second argument is read as "no host", and a callback
 *     named onBind or hostReady is a callback.
 *   - a host that is all addresses: '0.0.0.0', '::', '::0', '[::]', '0:0:0:0:0:0:0:0' or '' (an argument or a host:);
 *   - listen({ ... port ... }) with no host key ({ port, host } shorthand counts as one);
 *   - createServer(...).listen() with no arguments (a random port on all addresses).
 * Not TCP, so allowed: a named pipe or socket path (listen(addr), listen(at, res), listen('\\\\.\\pipe\\x')), and a
 * helper's own .listen() (board.listen()), whose inside is scanned where it is written.
 *
 * Which files: what runs on a development box: `*.test.js`, `engine/*.test.js`, test-support/*.js, the browser
 * checks (docs/browser-checks/*.js) and the tools (tools/*.js, tools/lib/*.js). Comment lines are skipped.
 *
 * Limits, accepted: a line scanner, not a parser. Not read right: a listen split over lines; a port the scanner does
 * not see as one (listen(n), listen(Number(port)), listen(+port)); a bracket or comma inside a string argument
 * (listen(0, ')')). Not scanned, by choice: shell scripts that embed a `node -e` listen (tools/*.sh; the two that do
 * today bind '::1' and a host variable) and deeper subfolders. The comment skip also passes over any line that starts
 * with '*', so a multi-line template string whose line starts with '*' would be missed. None of these holds a host-less listen today; the
 * controls below pin the forms that are in the tree.
 *
 *   node --test test-support.listen-host-10748.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = __dirname;
// Fail closed (reviews 1 and 2): a second argument counts as a host only when it is a string literal, or an expression
// whose LAST name segment is a host's name (`host`, `HOST`, `bindHost()`, `opts.address`, `ip`). Anything else, a
// callback by any name included (`onBind`, `hostReady`, `onAddressReady`), means no host was given. A host that IS all
// addresses counts as none.
const HOST_LAST_SEGMENT = /^(?:[a-z]*host(?:name)?|[a-z]*addr(?:ess)?|ip|interface)$/i;
// Review 3: a name that reads as an event handler is a callback even when it ends in a host word (onBindAddress,
// gotHost, checkInterface, handleAddress).
const HANDLER_NAME = /^(?:on|got|handle|when|after|before|check|did|will|then)[A-Z_]/;
const isHostNamed = (a) => {
  const last = String(a).replace(/\(\s*\)$/, '').split('.').pop().trim();
  return !HANDLER_NAME.test(last) && HOST_LAST_SEGMENT.test(last);
};
const ALL_ADDRESSES = new Set(['0.0.0.0', '::', '', '::0', '[::]', '0:0:0:0:0:0:0:0']);
const stringValue = (a) => { const m = /^(['"`])(.*)\1$/.exec(a); return m ? m[2] : null; };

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

/** Why a host argument does not name one address, or null when it does. */
function hostProblem(a) {
  if (a === undefined) return 'a port and no host';
  const s = stringValue(a);
  if (s !== null) return ALL_ADDRESSES.has(s) ? 'a host that is all addresses (' + JSON.stringify(s) + ')' : null;
  // A function is never a host, whatever its body names (the browser checks' probe calls s.address() inside one).
  if (/=>/.test(a) || /^(\(|async\b|function\b)/.test(a)) return 'a port and no host';
  return isHostNamed(a) ? null : 'a port and no host';
}

/** Why one listen call is host-less TCP, or null when it names a host or is not TCP. */
function hostless(call) {
  const args = splitArgs(call.args);
  if (args.length === 0) return /createServer\([^]*\)\s*$/.test(call.before) ? 'createServer().listen() with no arguments' : null;
  const first = args[0];
  if (first.startsWith('{')) {
    if (!/\bport\b/.test(first)) return null;
    const m = /\bhost\s*:\s*([^,}]+)/.exec(first);
    if (m) return hostProblem(m[1].trim());
    if (/[{,]\s*host\s*[,}]/.test(first)) return null;   // review 2: the shorthand { port, host }
    return 'an options object with a port and no host';
  }
  if (!isPortLike(first)) return null;   // a pipe or socket path, or something that is not a port
  return hostProblem(args[1]);
}

/** Every host-less TCP listen in a file's text, as { line, why, text }. */
function scan(text) {
  const found = [];
  text.split('\n').forEach((line, i) => {
    if (/^\s*(\/\/|\/\*|\*)/.test(line)) return;   // review 2: a comment that writes about a listen is not one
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

/* What runs on a development box: the suite (*.test.js, engine/*.test.js), its helpers (test-support/*.js), the
   browser checks (docs/browser-checks/*.js, run by the browser-check gate for every web/ change) and the tools
   (tools/*.js). Review 1: the browser checks held ten host-less port probes the suite-only scope missed. */
function suiteFiles() {
  const files = [];
  const add = (dir, keep) => { for (const f of fs.readdirSync(path.join(ROOT, dir))) if (keep(f)) files.push(dir ? dir + '/' + f : f); };
  add('', (f) => f.endsWith('.test.js'));
  add('engine', (f) => f.endsWith('.test.js'));
  add('test-support', (f) => f.endsWith('.js'));
  add('docs/browser-checks', (f) => f.endsWith('.js'));
  add('tools', (f) => f.endsWith('.js'));
  add('tools/lib', (f) => f.endsWith('.js'));
  return files.filter((f) => !EXEMPT.has(f)).sort();
}

test('#10748 CONTROL: host-less TCP listens are found, including the old winleak stub', () => {
  const bad = [
    "const STUB = \"require('node:http').createServer().listen(0); setInterval(() => {}, 1000);\\n\";",
    'server.listen(0, () => { done(); });',
    'await new Promise((res) => srv.listen(port, res));',
    's.listen({ port: 0 }, cb);',
    'http.createServer(handler).listen();',
    // review 1: a callback by a name no list could hold, and hosts that are all addresses
    'server.listen(port, onListen);',
    "server.listen(0, '0.0.0.0', () => resolve());",
    "server.listen(port, '::');",
    "s.listen({ port: 0, host: '0.0.0.0' }, cb);",
    // review 2: callbacks whose names contain host, addr or bind are still callbacks; another spelling of all addresses
    'server.listen(port, onBind);',
    'server.listen(port, hostReady);',
    'server.listen(0, onAddressReady);',
    "s.listen(0, '::0');",
    // review 3: handler names that END in a host word are still callbacks
    'server.listen(port, onBindAddress);',
    'server.listen(0, gotHost);',
    'server.listen(0, checkInterface);',
    // review 1: the browser checks' old free-port probe
    "['-e', \"const s=require('node:net').createServer();s.listen(0,()=>{console.log(s.address().port);s.close();});\"]",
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
    'server.listen(port, bindHost());',
    'srv.listen(port, opts.address, cb);',
    "s.listen({ port, host: '127.0.0.1', exclusive: true }, cb);",
    // review 2: the shorthand host key, a constant named HOST, and a comment that writes about a listen
    's.listen({ port, host }, cb);',
    'server.listen(port, HOST, () => resolve());',
    '  // see server.listen(0, cb): a comment, not a listen',
  ];
  for (const line of good) assert.deepEqual(scan(line), [], 'flagged: ' + line);
});

test('#10748: nothing that runs on a development box (suite, helpers, browser checks, tools) listens with no host or on all addresses', () => {
  const files = suiteFiles();
  assert.ok(files.length > 100, 'control: the file list is the suite (' + files.length + ' files)');
  assert.ok(files.includes('tools.run-tests-winleak-9278.test.js'), 'control: the file that held the stub is scanned');
  const found = [];
  for (const f of files) for (const hit of scan(fs.readFileSync(path.join(ROOT, f), 'utf8'))) found.push(f + ':' + hit.line + ' (' + hit.why + '): ' + hit.text);
  assert.deepEqual(found, [], 'name the host (127.0.0.1) in each:\n' + found.join('\n'));
});
