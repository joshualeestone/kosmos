'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#8909 review 3: what web/sw.js serves from its cache on the board's own (http) page carries the board's
 * connect policy, so a page put into Cache Storage by script, and served while the board is down, cannot open a
 * WebSocket to another port on this computer. On the Kosmos+ address (https) the cached copy is served as it is.
 * The worker's real fetch handler runs against stubbed caches and fetch, with real Responses (web.sw-shell-4103's way).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
/* kosmos#10049: the board's whole page policy (connect-src 'self' was its first directive, kosmos#8909). */
const POLICY = "default-src 'self' data: blob: https:; connect-src 'self'; img-src 'self' data: blob: https:; media-src 'self' data: blob: https:; font-src 'self' data: https:; frame-src 'self' https:; object-src 'none'; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: https:; style-src 'self' 'unsafe-inline' data: blob: https:; form-action 'self' https:";
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, 'web', 'sw.js'), 'utf8');
const FORGED = '<!doctype html><html><body><script>/* put here by page script */</script></body></html>';

function worker(origin, cached, fetchImpl) {
  const handlers = {};
  const u = new URL(origin);
  const caches = {
    open: async () => ({ put: async () => {}, addAll: async () => {} }), keys: async () => [], delete: async () => true,
    match: async (k) => { const key = typeof k === 'string' ? k : new URL(k.url).pathname; return cached[key] ? cached[key]() : undefined; },
  };
  const self = { addEventListener: (k, f) => { handlers[k] = f; }, location: { origin: u.origin, hostname: u.hostname, protocol: u.protocol }, skipWaiting() {} };
  // eslint-disable-next-line no-new-func
  new Function('self', 'caches', 'fetch', src)(self, caches, fetchImpl);
  return handlers;
}
async function ask(handlers, url, mode) {
  const waits = []; let responded;
  handlers.fetch({ request: { method: 'GET', url, mode, headers: new Headers() }, respondWith(p) { responded = p; }, waitUntil(p) { waits.push(p); } });
  const res = await responded;
  await Promise.all(waits);
  return res;
}
const down = async () => { throw new TypeError('Failed to fetch'); };
const forged = () => new Response(FORGED, { status: 200, headers: { 'content-type': 'text/html' } });
const manifest = () => new Response('{"name":"Kosmos"}', { status: 200, headers: { 'content-type': 'application/manifest+json' } });

test('#8909: the board down, a page in the cache is served on this computer with the connect policy, its body intact', async () => {
  for (const host of ['http://127.0.0.1:16180', 'http://localhost:16180', 'http://[::1]:16180', 'http://192.168.1.20:16180']) {
    const h = worker(host, { '/': forged }, down);
    const res = await ask(h, host + '/', 'navigate');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-security-policy'), POLICY, host + ': the cached page is served without the policy');
    assert.equal(res.headers.get('content-type'), 'text/html', host + ': the cached page lost its own headers');
    assert.equal(await res.text(), FORGED);
  }
});

test('#8909 review 4: a copy forged with a loose policy keeps it, but ours is enforced beside it, never merged away', async () => {
  const loose = () => new Response(FORGED, { status: 200, headers: { 'content-type': 'text/html', 'content-security-policy': 'connect-src *' } });
  const h = worker('http://127.0.0.1:16180', { '/': loose }, down);
  const res = await ask(h, 'http://127.0.0.1:16180/', 'navigate');
  assert.equal(res.headers.get('content-security-policy'), 'connect-src *, ' + POLICY, 'ours is not a separate, enforced policy');
});

test('#8909 review 5: an opaque copy in the cache (which cannot carry a header) is refused on this computer, not served bare', async () => {
  const opaque = () => { const r = new Response(null, { status: 200 }); Object.defineProperty(r, 'type', { value: 'opaque' }); return r; };
  const h = worker('http://127.0.0.1:16180', { '/': opaque }, down);
  const res = await ask(h, 'http://127.0.0.1:16180/', 'navigate');
  assert.equal(res.type, 'error', 'an opaque cached copy was served without the policy');
});

test('#8909: a cached shell asset (the manifest) is served on this computer with the policy too', async () => {
  const h = worker('http://127.0.0.1:16180', { '/manifest.webmanifest': manifest }, down);
  const res = await ask(h, 'http://127.0.0.1:16180/manifest.webmanifest', 'no-cors');
  assert.equal(res.headers.get('content-security-policy'), POLICY);
  assert.equal(await res.text(), '{"name":"Kosmos"}');
});

test('#8909 control: on the Kosmos+ address (https) the cached copy is served as it is', async () => {
  const h = worker('https://hers.kosmosplus.com', { '/': forged, '/manifest.webmanifest': manifest }, down);
  const page = await ask(h, 'https://hers.kosmosplus.com/', 'navigate');
  assert.equal(page.headers.get('content-security-policy'), null, 'the policy would block the other-computers read there');
  assert.equal(await page.text(), FORGED);
  const m = await ask(h, 'https://hers.kosmosplus.com/manifest.webmanifest', 'no-cors');
  assert.equal(m.headers.get('content-security-policy'), null);
});

test('#8909 control: the board up, its own answer is passed through untouched (it carries its own policy)', async () => {
  const live = new Response('live', { status: 200, headers: { 'content-security-policy': POLICY } });
  const h = worker('http://127.0.0.1:16180', {}, async () => live);
  const res = await ask(h, 'http://127.0.0.1:16180/', 'navigate');
  assert.equal(res, live, 'the network answer was rebuilt');
});
