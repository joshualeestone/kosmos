'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#8909: every response the board makes on this computer carries a Content-Security-Policy that lets the
   document connect only to the board itself, so script in the page (or in a same-origin frame or popup it opens) cannot
   open a WebSocket to another port here (WebView2's request filter in the Windows window never sees a WebSocket
   handshake, and the handshake would carry the board's cookie). A request that came through a forwarder (the Kosmos+
   tunnel) gets no policy, so the other-computers read keeps working there.
   Driven through the real server, not a grep of its source. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert');
/* kosmos#10049: the board's whole page policy (connect-src 'self' was its first directive, kosmos#8909). */
const POLICY = "default-src 'self' data: blob: https:; connect-src 'self'; img-src 'self' data: blob: https:; media-src 'self' data: blob: https:; font-src 'self' data: https:; frame-src 'self' https:; object-src 'none'; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: https:; style-src 'self' 'unsafe-inline' data: blob: https:; form-action 'self' https:";
const POLICY_RE = POLICY.replace(/[.*+?^${}()|[\]\\]/g, (c) => '\\' + c);

const FAKE_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-connect-8909-'));
process.env.HOME = FAKE_HOME;
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
/* kosmos#1651: DRY_RUN stops tmux WRITES; the roster is a READ and only TMUX_BIN redirects one. */
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-connect-8909-data-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-connect-8909-proj-'));
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-connect-8909-work-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-connect-8909-launch-'));

const { start, server } = require('./server');
test.before(async () => { await start(0); });
test.after(() => { server.closeAllConnections(); server.close(); });

test('#8909: GET / on this computer may connect only to the board; through a forwarder it is sent no policy', async () => {
  const base = `http://127.0.0.1:${server.address().port}/`;

  for (const enc of ['identity', 'gzip, br']) {   // both of sendPage's paths (plain and compressed)
    const local = await fetch(base, { headers: { 'accept-encoding': enc } });
    assert.equal(local.status, 200);
    await local.arrayBuffer();
    assert.equal(local.headers.get('content-security-policy'), POLICY, 'the page opened on this computer may connect anywhere (' + enc + ')');
  }
  const head = await fetch(base, { method: 'HEAD' });
  assert.equal(head.headers.get('content-security-policy'), POLICY, 'HEAD / differs from GET /');

  /* Review 2: any same-origin response can be opened in a frame or a popup and connected from, so every response
     carries it: the manifest, the service worker, a JSON route, a 404, a route answered before the token gate. */
  for (const p of ['manifest.webmanifest', 'sw.js', 'api/health', 'api/status', 'no-such-route-8909']) {
    const res = await fetch(base + p);
    await res.arrayBuffer();
    assert.equal(res.headers.get('content-security-policy'), POLICY, '/' + p + ' (' + res.status + ') goes out without the policy, so a frame of it reopens the route');
  }
  /* A route with its own, stricter policy keeps it (the diagnostics download). */
  const own = await fetch(base + 'api/diagnostics');
  await own.arrayBuffer();
  assert.equal(own.headers.get('content-security-policy'), "default-src 'none'; sandbox", 'a route\'s own policy was replaced by the board-wide one');

  for (const fwd of [{ 'x-forwarded-for': '203.0.113.7' }, { 'x-forwarded-host': 'a.example' }, { forwarded: 'for=203.0.113.7' }, { 'x-forwarded-for': '' }]) {
    const res = await fetch(base, { headers: fwd });
    await res.arrayBuffer();
    assert.equal(res.status, 200, 'a forwarded GET / is not served: ' + JSON.stringify(fwd));
    assert.equal(res.headers.get('content-security-policy'), null, 'a forwarded page is sent the policy, which would block the other-computers read: ' + JSON.stringify(fwd));
    const sw = await fetch(base + 'sw.js', { headers: fwd });
    await sw.arrayBuffer();
    /* Review 7: the worker leaves other origins' requests alone, so the other-computers read never passes through it, and
       it keeps the policy over the tunnel too. */
    assert.equal(sw.headers.get('content-security-policy'), POLICY, 'a forwarded sw.js lost the policy: ' + JSON.stringify(fwd));
    /* Review 6: the two replies that lose the policy are never kept for another use. */
    assert.equal(res.headers.get('cache-control'), 'no-store', 'a forwarded page without the policy can be cached');
    /* Review 6: a forwarding header is one page script can send itself, so any OTHER reply keeps the policy with it: a
       cacheable one (the manifest, an icon) fetched that way would otherwise sit in the HTTP cache without it. */
    for (const p of ['manifest.webmanifest', 'icons/kosmos-192.png', 'api/health']) {
      const r = await fetch(base + p, { headers: fwd });
      await r.arrayBuffer();
      assert.equal(r.headers.get('content-security-policy'), POLICY, '/' + p + ' fetched with ' + JSON.stringify(fwd) + ' goes out without the policy');
    }
  }
});

test('#8909 review 3: a request Node itself refuses (before the handler) is answered with the policy too', async () => {
  const net = require('node:net');
  const raw = (text) => new Promise((resolve, reject) => {
    const s = net.connect(server.address().port, '127.0.0.1');
    let got = '';
    s.on('data', (d) => { got += d; });
    s.on('end', () => resolve(got));
    s.on('error', reject);
    s.setTimeout(10000, () => { s.destroy(); reject(new Error('no answer')); });
    s.write(text);
  });
  const big = await raw('GET / HTTP/1.1\r\nHost: 127.0.0.1\r\nX-Pad: ' + 'a'.repeat(20000) + '\r\n\r\n');
  assert.match(big, /^HTTP\/1\.1 431 /, 'a header past the limit is no longer 431');
  assert.match(big, new RegExp('\\r\\nContent-Security-Policy: ' + POLICY_RE + '\\r\\n', 'i'), 'Node\'s own 431 goes out without the policy');
  const bad = await raw('NOT A REQUEST\r\n\r\n');
  assert.match(bad, /^HTTP\/1\.1 400 /);
  assert.match(bad, new RegExp('\\r\\nContent-Security-Policy: ' + POLICY_RE + '\\r\\n', 'i'), 'Node\'s own 400 goes out without the policy');
  const odd = await raw('GET / HTTP/1.1\r\nHost: 127.0.0.1\r\nExpect: something-8909\r\nConnection: close\r\n\r\n');
  assert.match(odd, /^HTTP\/1\.1 417 /);
  assert.match(odd, new RegExp('\\r\\ncontent-security-policy: ' + POLICY_RE + '\\r\\n', 'i'), 'Node\'s own 417 goes out without the policy');

  /* Review 4: the connection is closed by the board (a client that never closes is not left holding it). */
  /* Watched from the board's side: its socket for this client must close while the client keeps its side open. */
  const closed = await new Promise((resolve) => {
    let client = null;
    const onConn = (sock) => {   // the only connection made while this listener is on (nothing else runs here)
      server.off('connection', onConn);
      sock.on('close', () => { client.destroy(); resolve(true); });
    };
    server.on('connection', onConn);
    client = net.connect({ port: server.address().port, host: '127.0.0.1', allowHalfOpen: true });
    client.on('error', () => {});
    client.on('end', () => {});   // the client never closes its side
    client.on('connect', () => client.write('NOT A REQUEST\r\n\r\n'));
    setTimeout(() => { server.off('connection', onConn); client.destroy(); resolve(false); }, 5000);
  });
  assert.ok(closed, 'after its 400 the board kept the connection open until the client closed it');

  /* Review 4: a malformed request pipelined behind a good one never lands inside the good one's reply. */
  /* Review 5: the "a reply is already going out" guard, called directly (over a real socket the board's handler is
     async, so a pipelined bad request always lands before the good reply starts, and cannot reach the guard). */
  const handler = server.listeners('clientError').find((f) => /CLIENT_ERROR_STATUS/.test(String(f)));
  assert.ok(handler, 'the board has no clientError handler of its own');
  const fake = (httpMessage) => {
    const s = { writable: true, _httpMessage: httpMessage, wrote: [], destroyed: 0 };
    s.write = (t) => { s.wrote.push(t); return true; };
    s.destroy = () => { s.destroyed++; };
    return s;
  };
  const parseErr = Object.assign(new Error('bad'), { code: 'HPE_INVALID_METHOD' });
  const sending = fake({ headersSent: true });
  handler(parseErr, sending);
  assert.deepEqual(sending.wrote, [], 'a 400 was written into a reply already being sent');
  assert.equal(sending.destroyed, 1, 'the connection under a reply already being sent was not closed');
  const idle = fake(null);
  handler(parseErr, idle);
  assert.equal(idle.wrote.length, 1);
  assert.match(idle.wrote[0], new RegExp('^HTTP/1\\.1 400 Bad Request\\r\\nContent-Security-Policy: ' + POLICY_RE + '\\r\\n'));
  assert.equal(idle.destroyed, 1);
  const ext = fake(null);
  handler(Object.assign(new Error('ext'), { code: 'HPE_CHUNK_EXTENSIONS_OVERFLOW' }), ext);
  assert.match(ext.wrote[0], /^HTTP\/1\.1 413 /, 'a chunk-extension overflow is not 413, as Node answers it');

  /* A smoke test only (review 6): over a real socket the handler is async, so both outcomes below are expected and the
     guard itself is proven by the direct calls above. Like Node's own handler: a 400 before the good reply has started
     (then the connection closes), or none at all once
     it has; never a 400 inside the good reply's body. */
  const piped = await raw('GET /manifest.webmanifest HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\nNOT A REQUEST\r\n\r\n');
  if (piped.startsWith('HTTP/1.1 200')) {
    const len = Number((/\r\ncontent-length: (\d+)\r\n/i.exec(piped) || [])[1]);
    const after = piped.slice(piped.indexOf('\r\n\r\n') + 4 + len);
    assert.ok(Number.isFinite(len) && !/HTTP\/1\.1 400/.test(piped.slice(0, piped.length - after.length)), 'the 400 landed inside the manifest\'s reply');
  } else {
    assert.match(piped, /^HTTP\/1\.1 400 [^]*\r\n\r\n$/, 'neither the good reply nor a clean 400: ' + JSON.stringify(piped.slice(0, 60)));
  }
});

test('#8909: the other-computers read, the one cross-origin connection, runs only on an https page', () => {
  /* The policy is skipped for forwarded requests on the premise that oaReadOne is the page's only cross-origin
     connection and runs only over https (the tunnel). If either premise goes, this fails rather than the read
     silently breaking on this computer, or a new cross-origin call slipping past the policy unnoticed. */
  const page = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  const absolute = page.match(/\bfetch\(\s*['"`]https?:/g) || [];
  assert.equal(absolute.length, 1, 'the page fetches a new absolute URL written out (this sees literal URLs only; a fetch built from a constant is not seen): decide whether the board-page policy allows it');
  assert.match(page, /await fetch\(\s*'https:\/\/'\s*\+\s*c\.address\b/, 'the one absolute fetch is no longer the other-computers read');
  const eligible = page.slice(page.indexOf('function oaEligible('), page.indexOf('\n}\n', page.indexOf('function oaEligible(')));
  assert.match(eligible, /protocol\s*!==\s*'https:'\s*\)\s*return false/,
    'the other-computers read no longer requires an https page, so a page on this computer would run it into the policy');
  assert.doesNotMatch(page, /new (?:WebSocket|EventSource|SharedWorker|XMLHttpRequest)\(|sendBeacon\(/, 'the page opens a WebSocket, EventSource, SharedWorker or XHR, or sends a beacon: check it is same-origin');
});

/* kosmos#10049: the plain-browser half. Every load type the page can make is limited to the board itself, embedded data
   or blob, or https, so no image, media, font, frame, object, script, style or form post can go to another port on this
   computer over plain http (it would carry the board's cookie). Read from the header the real server sends. */
test('#10049: every load type in the page policy allows only the board, data/blob or https, never plain http', async () => {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/`);
  await res.arrayBuffer();
  const sent = res.headers.get('content-security-policy');
  assert.equal(sent, POLICY);
  const dirs = new Map(sent.split(';').map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
  const ALLOWED = new Set(["'self'", 'data:', 'blob:', 'https:', "'unsafe-inline'", "'unsafe-eval'", "'none'"]);
  for (const k of ['default-src', 'connect-src', 'img-src', 'media-src', 'font-src', 'frame-src', 'object-src', 'script-src', 'style-src', 'form-action']) {
    assert.ok(dirs.has(k), k + ' is missing, so that load type falls back to default-src (or, for default-src itself, to no limit at all)');
    for (const v of dirs.get(k)) assert.ok(ALLOWED.has(v), k + ' allows ' + v);
  }
  assert.deepEqual(dirs.get('connect-src'), ["'self'"], 'connect-src is the #8909 rule and stays the board only');
  assert.deepEqual(dirs.get('object-src'), ["'none'"]);
  for (const [k, v] of dirs) for (const x of v) assert.ok(ALLOWED.has(x), k + ' allows ' + x + ' (a directive not listed above is checked too)');
});

/* kosmos#10049: web/sw.js puts the same policy back on a page it serves from its cache, so the two strings must not
   drift apart. Read from the sw.js the real server serves. */
test('#10049: the service worker carries the same page policy the server sends', async () => {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/sw.js`);
  const src = await res.text();
  const m = src.match(/^const CONNECT_POLICY = "([^"]*)";$/m);
  assert.ok(m, 'sw.js no longer declares CONNECT_POLICY on one line');
  assert.equal(m[1], res.headers.get('content-security-policy'), 'sw.js and the server send different policies');
});
