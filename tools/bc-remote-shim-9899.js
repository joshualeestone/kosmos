'use strict';
/**
 * kosmos#9899 PROBE, NOT FOR MERGE: arm B, every page check as a Kosmos+ remote view.
 *
 * Loaded with NODE_OPTIONS="--require <this file>" so no check is edited. A Cloud customer reaches the board through
 * the tunnel: the board sees loopback, and the page's own address is a Kosmos+ host, which is all kplusRemote() reads
 * (location.hostname). This does the same, as mobile-shots --remote does (#5510, fetchBoard):
 *   - page.goto to http://127.0.0.1:<port> or http://localhost:<port> goes to http://kc<port>.kosmosplus.test instead
 *     (.test never resolves, so a slip fails rather than reaching a real host);
 *   - every context answers that host by fetching from 127.0.0.1:<port>, with Origin and Referer put back to the
 *     board's (the board refuses a write from another site, and its Host guard refuses a non-loopback Host);
 *   - a check's own route.continue() or route.fetch() on that host is sent to the board the same way, instead of to a
 *     host that does not exist (61 checks call one of them).
 * Not covered, by design: launchPersistentContext, a page's own fetch() to a loopback address (cross-origin now),
 * and page.url() compared with loopback. Those rows are marked harness, not product.
 * KOSMOS_BC_REMOTE_SHIM_LOG=1 prints each rewrite once per port to stderr (the run's evidence that it engaged).
 */
const Module = require('module');

const HOST = (port) => `kc${port}.kosmosplus.test`;
const REMOTE_RE = /^http:\/\/kc(\d+)\.kosmosplus\.test(?=[/?#]|$)/;
const LOOP_RE = /^http:\/\/(?:127\.0\.0\.1|localhost):(\d+)(?=[/?#]|$)/;
const said = new Set();
const say = (msg) => {
  if (process.env.KOSMOS_BC_REMOTE_SHIM_LOG !== '1' || said.has(msg)) return;
  said.add(msg);
  process.stderr.write(`[remote-shim 9899] ${msg}\n`);
};

const toRemote = (u) => (typeof u === 'string' ? u.replace(LOOP_RE, (_m, port) => `http://${HOST(port)}`) : u);
const toBoard = (u) => (typeof u === 'string' ? u.replace(REMOTE_RE, (_m, port) => `http://127.0.0.1:${port}`) : u);
const isRemote = (u) => typeof u === 'string' && REMOTE_RE.test(u);

function boardHeaders(request, extra) {
  const h = { ...request.headers(), ...(extra || {}) };
  if (h.origin && isRemote(h.origin)) h.origin = toBoard(h.origin);
  if (h.referer && isRemote(h.referer)) h.referer = toBoard(h.referer);
  return h;
}

let routePatched = false;
function patchRoute(route) {
  if (routePatched || !route) return;
  routePatched = true;
  const proto = Object.getPrototypeOf(route);
  const fetch0 = proto.fetch;
  const continue0 = proto.continue;
  proto.fetch = function fetch(opts = {}) {
    const url = opts.url || this.request().url();
    if (!isRemote(url)) return fetch0.call(this, opts);
    return fetch0.call(this, { ...opts, url: toBoard(url), headers: boardHeaders(this.request(), opts.headers) });
  };
  proto.continue = async function cont(opts = {}) {
    const url = opts.url || this.request().url();
    if (!isRemote(url)) return continue0.call(this, opts);
    const res = await fetch0.call(this, { ...opts, url: toBoard(url), headers: boardHeaders(this.request(), opts.headers) });
    return this.fulfill({ response: res });
  };
}

function wrapHandler(handler) {
  if (typeof handler !== 'function') return handler;
  return function routed(route, ...rest) { patchRoute(route); return handler.call(this, route, ...rest); };
}

const patchedProtos = new WeakSet();
function patchPage(page) {
  const proto = Object.getPrototypeOf(page);
  if (patchedProtos.has(proto)) return;
  patchedProtos.add(proto);
  const goto0 = proto.goto;
  proto.goto = function goto(url, opts) {
    const to = toRemote(url);
    if (to !== url) say(`goto ${url.match(LOOP_RE)[0]} -> ${to.match(REMOTE_RE)[0]}`);
    return goto0.call(this, to, opts);
  };
  const route0 = proto.route;
  proto.route = function route(url, handler, opts) { return route0.call(this, url, wrapHandler(handler), opts); };
}

async function proxy(context) {
  await context.route(REMOTE_RE, async (route) => {
    patchRoute(route);
    try { await route.fulfill({ response: await route.fetch() }); }   // route.fetch is patched: it goes to the board
    catch { await route.abort().catch(() => {}); }
  });
  const ctxProto = Object.getPrototypeOf(context);
  if (!patchedProtos.has(ctxProto)) {
    patchedProtos.add(ctxProto);
    const route0 = ctxProto.route;
    ctxProto.route = function route(url, handler, opts) { return route0.call(this, url, wrapHandler(handler), opts); };
    const newPage0 = ctxProto.newPage;
    ctxProto.newPage = async function newPage(...a) { const p = await newPage0.apply(this, a); patchPage(p); return p; };
  }
}

function patchBrowser(browser) {
  const proto = Object.getPrototypeOf(browser);
  if (patchedProtos.has(proto)) return;
  patchedProtos.add(proto);
  const newContext0 = proto.newContext;
  proto.newContext = async function newContext(...a) { const c = await newContext0.apply(this, a); await proxy(c); return c; };
  // Browser.newPage makes its context through this.newContext, so it is covered; its page is patched there too.
}

function patchPlaywright(pw) {
  for (const name of ['chromium', 'webkit', 'firefox']) {
    const bt = pw && pw[name];
    if (!bt || bt.__remoteShim9899) continue;
    const launch0 = bt.launch.bind(bt);
    bt.launch = async (...a) => { const b = await launch0(...a); patchBrowser(b); return b; };
    bt.__remoteShim9899 = true;
  }
}

const load0 = Module._load;
Module._load = function load(request, parent, isMain) {
  const m = load0.apply(this, arguments);
  if (request === 'playwright' || request === 'playwright-core') patchPlaywright(m);
  return m;
};
module.exports = { toRemote, toBoard, isRemote };
