'use strict';
/**
 * kosmos#6970, the Windows half of #6968 (install/kosmos, cli.refused-retry-6968.test.js): a board that is listening
 * can still refuse a connection (too busy to take new ones, or restarting). The Windows `kosmos` used to end a refused
 * request in "We could not reach Kosmos to ... Is it running?", which agents read as down. call() now asks a refused
 * connection (at the board check or at the request: nothing reached the board) once more after the #4580 pause, and a
 * second refusal says what the command can see: a listener still there (busy) or nothing it can see listening.
 *
 * The refusals are real: a stub board that answers the board check (engine/boardproof.answer, through
 * test-support/proof-listener-1765.js) and then stops listening, so the kernel refuses the next connection. The
 * production path runs: the real board token from this test's own data folder, the real board check
 * (boardproof.boardHoldsToken) and the real fetch. Both are reached through the CLI's own seams (`proveBoard`, `fetch`)
 * only so the test can count the tries and SEE each refusal: a refuse-once board listens again when the refusal has
 * happened, before the CLI hears of it, never on a clock (#7258).
 *
 * The "nothing listening" words need netstat.exe, so those arms run on Windows only (tools/windows-tests.js runs this
 * file there, by its name); off Windows the command cannot tell and says the busy words, which the busy arm checks.
 */
require('./test-support/tmpscope');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-clirefused-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;   // the board token below is this test's, never this computer's
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const cli = require('./tools/windows/kosmos-cli');
const boardauth = require('./engine/boardauth');
const boardproof = require('./engine/boardproof');
const { answerProof, freePort } = require('./test-support/proof-listener-1765');

const BOARD = 'BOARDTOKEN_cli_6970_' + 'f'.repeat(32);
const AGENT = 'ef'.repeat(16);
fs.mkdirSync(path.dirname(boardauth.tokenPath()), { recursive: true });
fs.writeFileSync(boardauth.tokenPath(), BOARD);
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

const ON_WINDOWS = process.platform === 'win32';
const BUSY = (what) => new RegExp('^Kosmos did not take the connection, so we did not ' + what + ' and nothing was sent\\. This is usually a passing connection problem \\(Kosmos busy for a moment, or restarting\\): try again in a moment\\. It does not need a restart\\.$', 'm');
const NOTHING = (what, port) => new RegExp('^Kosmos did not take the connection and we could not see anything listening at http://127\\.0\\.0\\.1:' + port + ', so we did not ' + what + ' and nothing was sent\\. If Kosmos is restarting, try again in a moment\\.$', 'm');

const isRefused = (e) => {
  const one = (x) => Boolean(x && (x.code === 'ECONNREFUSED' || /ECONNREFUSED/.test(String(x.message || ''))));
  return Boolean(e && (one(e) || one(e.cause) || (e.cause && Array.isArray(e.cause.errors) && e.cause.errors.some(one))));
};

/**
 * A board on `port` (0: any). It answers the board check for BOARD, and each other request with `answer(req, body)`
 * (an object: 200 JSON; 'cut': the socket destroyed with no answer; 'hold': never answered). With `stopAfterProof`
 * it stops listening right after answering its first board check, so the request that follows is refused. Every
 * answer closes its connection, so no kept-alive socket carries a later try past a closed listener.
 */
async function startBoard({ port = 0, answer = () => ({}), stopAfterProof = false } = {}) {
  const seen = [];
  const held = [];
  let server = null;
  let stoppedOnce = false;
  const b = {
    seen, port: 0,
    url: () => 'http://127.0.0.1:' + b.port,
    listening: () => Boolean(server && server.listening),
    stop: () => new Promise((r) => {
      if (!server || !server.listening) { r(); return; }
      const s = server;
      s.close(() => r());
      if (s.closeAllConnections) s.closeAllConnections();
    }),
    listen: () => new Promise((resolve, reject) => {
      server = http.createServer(handler);
      server.once('error', reject);
      server.listen(b.port, '127.0.0.1', () => { b.port = server.address().port; resolve(); });
    }),
    close: async () => { for (const res of held) { try { res.socket.destroy(); } catch { /* gone */ } } await b.stop(); },
  };
  function handler(req, res) {
    if (answerProof(req, res, [BOARD])) {
      if (stopAfterProof && !stoppedOnce) { stoppedOnce = true; res.on('finish', () => { b.stop(); }); }
      return;
    }
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, body });
      const a = answer(req, body, seen.length);
      if (a === 'cut' || a === 'cut-stop') { req.socket.destroy(); if (a === 'cut-stop') b.stop(); return; }   // cut-stop: the reply cut, then a restart
      if (a === 'hold') { held.push(res); return; }
      const status = (a && a.__status) || 200;
      res.writeHead(status, { 'content-type': 'application/json', connection: 'close' });
      res.end(JSON.stringify(a && a.__status ? a.body || {} : a));
      if (a && a.__stop) res.on('finish', () => { b.stop(); });   // answered, then stopped listening
    });
  }
  b.port = port;
  await b.listen();
  return b;
}

/**
 * main() on the production path, through the two seams it already has, each a pass-through to the real thing:
 * `proveBoard` runs the real board check, `fetch` the real fetch. They count each try and call `onRefused` when a
 * try is really refused, BEFORE the CLI hears of it (so a refuse-once board is back before the retry, with no clock).
 * `fetchTo` sends the request to another address (the busy arm: a real refusal while the board keeps listening).
 * `fetchTimeoutMs` gives the request a shorter limit than the CLI's 15 s, so a real timeout comes fast.
 */
async function run(url, argv, opts = {}) {
  const out = [], err = [];
  const tries = { prove: 0, proveRefused: 0, fetch: [], fetchRefused: 0 };
  const code = await cli.main(argv, {
    env: { KOSMOS_AGENT_TOKEN: AGENT, KOSMOS_RETRY_PAUSE_MS: '0', ...(opts.env || {}) },
    url,
    out: (s) => out.push(s),
    err: (s) => err.push(s),
    readStdin: async () => ({ text: '', ended: true }),
    ...(opts.listening ? { listening: opts.listening } : {}),
    proveBoard: async (u, token, ms) => {
      tries.prove += 1;
      let why = '';
      const ok = await boardproof.boardHoldsToken(u, token, { timeoutMs: ms, onRefuse: (w) => { why = String(w || ''); } });
      if (!ok && /ECONNREFUSED/.test(why)) { tries.proveRefused += 1; if (opts.onRefused) await opts.onRefused('prove'); }
      return { ok, why };
    },
    fetch: async (u, init) => {
      tries.fetch.push(new URL(u).pathname);
      const target = opts.fetchTo ? String(u).replace(/^http:\/\/127\.0\.0\.1:\d+/, opts.fetchTo) : u;
      const i = opts.fetchTimeoutMs ? { ...init, signal: AbortSignal.timeout(opts.fetchTimeoutMs) } : init;
      try { return await fetch(target, i); } catch (e) {
        if (isRefused(e)) { tries.fetchRefused += 1; if (opts.onRefused) await opts.onRefused('fetch'); }
        throw e;
      }
    },
  });
  return { code, out: out.join('\n'), err: err.join('\n'), all: out.concat(err).join('\n'), tries };
}
const fetchesOf = (r, re) => r.tries.fetch.filter((p) => re.test(p)).length;
const OLD_WORDS = /Is it running|kosmos start|restart it/;
/* The CONTROL each "not asked again" arm starts with: the same verb, its first request refused once, goes through on
   call()'s retry. Without it those arms would pass on a command that never retries anything, so they could not tell
   a skipped retry from a missing one. */
async function assertRefusedOnceGoesThrough(argv, route, answer) {
  const board = await startBoard({ stopAfterProof: true, answer });
  try {
    const r = await run(board.url(), argv, { onRefused: () => board.listen() });
    assert.equal(r.tries.fetchRefused, 1, 'CONTROL: the first request was really refused: ' + JSON.stringify(r.tries));
    assert.equal(fetchesOf(r, route), 2, 'CONTROL: call() asks a refused ' + argv[0] + ' once more: ' + JSON.stringify(r.tries));
    assert.equal(r.code, 0, 'CONTROL: ' + r.all);
  } finally { await board.close(); }
}

test('#6970: refused once, then answered: `task list` goes through on the retry', async () => {
  const board = await startBoard({ stopAfterProof: true, answer: () => ({ tasks: [], count: 0, project: 'proj' }) });
  try {
    const r = await run(board.url(), ['task', 'list', 'proj'], { onRefused: () => board.listen() });
    assert.equal(r.code, 0, r.all);
    assert.doesNotMatch(r.all, /could not reach|did not take the connection|Is it running/);
    assert.equal(r.tries.fetchRefused, 1, 'the first request was really refused: ' + JSON.stringify(r.tries));
    assert.equal(fetchesOf(r, /\/api\/tasks/), 2, 'refused, then asked once more');
    assert.equal(board.seen.filter((s) => s.url.startsWith('/api/tasks')).length, 1, 'the refused try sent nothing; the retry sent it once');
  } finally { await board.close(); }
});

test('#6970: refused once, a WRITE (`msg`): sent once, on the retry, with its whole body', async () => {
  const board = await startBoard({ stopAfterProof: true, answer: () => ({ delivery: { state: 'placed', because: null, id: 'm1' } }) });
  try {
    const r = await run(board.url(), ['msg', 'mara', 'the', 'whole', 'body'], { onRefused: () => board.listen() });
    assert.equal(r.code, 0, r.all);
    assert.equal(r.tries.fetchRefused, 1, JSON.stringify(r.tries));
    assert.equal(fetchesOf(r, /\/api\/msg/), 2);
    const sends = board.seen.filter((s) => s.method === 'POST' && s.url.startsWith('/api/msg'));
    assert.equal(sends.length, 1, JSON.stringify(board.seen));
    assert.match(sends[0].body, /the whole body/);
    assert.doesNotMatch(r.err, /asking once more/, 'a refusal is not #4580\'s cut reply: nothing to say about a repeat');
  } finally { await board.close(); }
});

test('#6970: refused once at the board CHECK (the board was restarting): the check and the request go through on the retry', async () => {
  const port = await freePort();
  let board = null;
  try {
    const r = await run('http://127.0.0.1:' + port, ['room', 'proj'], {
      onRefused: async () => { if (!board) board = await startBoard({ port, answer: () => ({ posts: [], project: { id: 'proj' } }) }); },
    });
    assert.equal(r.code, 0, r.all);
    assert.equal(r.tries.proveRefused, 1, 'the first board check was really refused: ' + JSON.stringify(r.tries));
    assert.equal(r.tries.prove, 2);
    assert.equal(board.seen.filter((s) => /^\/api\/project\/proj\/room/.test(s.url)).length, 1, JSON.stringify(board.seen));
  } finally { if (board) await board.close(); }
});

test('#6970: refused twice with the board still listening (busy): the passing-problem words, never "is it running?"', async () => {
  // The board answers its check and keeps listening the whole time; the request goes to a port nothing holds, so it is
  // really refused while netstat still sees the board's listener (a full accept queue cannot be made on demand).
  const board = await startBoard({ answer: () => ({ tasks: [] }) });
  const closed = await freePort();
  try {
    const r = await run(board.url(), ['task', 'list', 'proj'], { fetchTo: 'http://127.0.0.1:' + closed });
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, BUSY('list tasks'), r.all);
    assert.doesNotMatch(r.all, OLD_WORDS);
    assert.doesNotMatch(r.all, /could not see anything listening/);
    assert.equal(r.tries.fetchRefused, 2, 'the words come after a second try, not after one: ' + JSON.stringify(r.tries));
    assert.deepEqual(board.seen, [], 'nothing was sent');
  } finally { await board.close(); }
});

test('#6970: refused twice with nothing listening: "could not see anything listening at URL", never "is it running?" or "start it"',
  { skip: !ON_WINDOWS && 'the command reads netstat.exe to see a listener, so off Windows it cannot tell and says the busy words' }, async () => {
    // The #6968 shape: the board answers its check, then stops listening and never comes back.
    const board = await startBoard({ stopAfterProof: true, answer: () => ({ tasks: [] }) });
    try {
      const r = await run(board.url(), ['task', 'list', 'proj']);
      assert.equal(r.code, 1, r.all);
      assert.match(r.err, NOTHING('list tasks', board.port), r.all);
      assert.doesNotMatch(r.all, /Is it running|kosmos start|restart it|passing connection problem/);
      assert.equal(r.tries.fetchRefused, 1, JSON.stringify(r.tries));
      assert.equal(r.tries.proveRefused, 1, 'the retry was refused at its board check: ' + JSON.stringify(r.tries));
      assert.deepEqual(board.seen, []);
    } finally { await board.close(); }
  });

test('#6970: a WRITE on a port nothing holds: asked twice, then the nothing-listening words (Windows) or the busy words', async () => {
  const port = await freePort();
  const r = await run('http://127.0.0.1:' + port, ['report', 'working', 'on it']);
  assert.equal(r.code, 1, r.all);
  assert.equal(r.tries.proveRefused, 2, JSON.stringify(r.tries));
  assert.match(r.err, ON_WINDOWS ? NOTHING('record that', port) : BUSY('record that'), r.all);
  assert.doesNotMatch(r.all, OLD_WORDS);
});

test('#6970: a timeout is not asked again (a write may have landed): one request, the #4466 busy words', async () => {
  await assertRefusedOnceGoesThrough(['report', 'working', 'on it'], /\/api\/report/, () => ({ recorded: true }));
  const board = await startBoard({ answer: () => 'hold' });
  try {
    const r = await run(board.url(), ['report', 'working', 'on it'], { fetchTimeoutMs: 300 });
    assert.equal(r.code, 3, r.all);   // kosmos#11125: a write that timed out is a maybe
    assert.equal(fetchesOf(r, /\/api\/report/), 1, JSON.stringify(r.tries));
    assert.equal(board.seen.filter((s) => s.url === '/api/report').length, 1);
    assert.match(r.err, /^Kosmos is running but too busy to answer, so we could not record that\. It may still have happened/m);
  } finally { await board.close(); }
});

test('#6970: a cut reply is asked again only where #4580 already asks: once for `room` (a read), twice for `msg`', async () => {
  await assertRefusedOnceGoesThrough(['room', 'proj'], /\/room$/, () => ({ posts: [], project: { id: 'proj' } }));
  const board = await startBoard({ answer: () => 'cut' });
  try {
    const room = await run(board.url(), ['room', 'proj']);
    assert.equal(room.code, 1, room.all);
    assert.equal(fetchesOf(room, /\/room$/), 1, JSON.stringify(room.tries));
    const msg = await run(board.url(), ['msg', 'mara', 'hello']);
    assert.equal(msg.code, 3, msg.all);
    assert.equal(fetchesOf(msg, /\/api\/msg/), 2, '#4580\'s one more ask, and no more: ' + JSON.stringify(msg.tries));
    assert.equal(msg.tries.fetchRefused, 0);
  } finally { await board.close(); }
});

for (const [verb, argv, route, placed] of [
  ['msg', ['msg', 'mara', 'only once'], /^\/api\/msg/, { delivery: { state: 'placed', because: null, id: 'm1' } }],
  ['post', ['post', 'proj', 'only once'], /^\/api\/post/, { delivery: { state: 'placed' } }],
]) {
  test('#6970: ' + verb + '\'s second ask after a cut reply is one plain try: a board that restarted is not asked a third time', async () => {
    await assertRefusedOnceGoesThrough(argv, route, () => placed);   // its FIRST ask keeps call()'s retry
    // The first send's reply is cut and the board restarts (stops listening; a restarted board has forgotten the first
    // copy). The second ask (#4580) is refused. The board comes back as soon as that refusal happens, so a third ask
    // would land and deliver the message twice: this arm fails if the second ask is given call()'s refused retry.
    const board = await startBoard({ answer: (req) => (route.test(req.url) ? 'cut-stop' : {}) });
    try {
      const r = await run(board.url(), argv, { onRefused: () => board.listen() });
      // Each ask starts with the board check; the restarted board refuses the second ask's check, so it sends nothing.
      assert.equal(r.tries.proveRefused + r.tries.fetchRefused, 1, 'the second ask was really refused: ' + JSON.stringify(r.tries));
      assert.equal(r.tries.prove, 2, 'the first ask and #4580\'s second, no third: ' + JSON.stringify(r.tries));
      assert.equal(fetchesOf(r, route), 1, JSON.stringify(r.tries));
      assert.equal(board.seen.filter((s) => route.test(s.url)).length, 1, 'delivered once: ' + JSON.stringify(board.seen));
      assert.equal(r.code, 3, 'the first send may have landed, so it is a maybe: ' + r.all);
    } finally { await board.close(); }
  });
}

test('#6970: `task ran` is one plain try each time: its own loop asks again (3 tries, not 6), then the refused words', async () => {
  const port = await freePort();
  const r = await run('http://127.0.0.1:' + port, ['task', 'ran', 'proj', '1', 'found nothing']);
  assert.equal(r.code, 1, r.all);
  assert.equal(r.tries.proveRefused, 3, 'three tries, each one plain: ' + JSON.stringify(r.tries));
  assert.equal(r.tries.prove, 3, JSON.stringify(r.tries));
  assert.match(r.err, ON_WINDOWS ? NOTHING('record that run', port) : BUSY('record that run'), r.all);
  assert.doesNotMatch(r.all, /once Kosmos is running|Is it running/);
});

test('#6970: `task ran` answered 503 and then refused: not recorded, "busy and then did not take the connection"', async () => {
  // It reached the board (a 503: not recorded), so "nothing was sent" would be wrong; the board then stops listening.
  const board = await startBoard({ answer: () => ({ __status: 503, __stop: true, body: { error: 'the board could not check who is running' } }) });
  try {
    const r = await run(board.url(), ['task', 'ran', 'proj', '1', 'found nothing']);
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, /^Kosmos was busy and then did not take the connection, so that run was not recorded\. Try again in a moment; it does not need a restart\.$/m, r.all);
    assert.doesNotMatch(r.all, /nothing was sent|once Kosmos is running|Is it running/);
    assert.equal(board.seen.filter((s) => /\/task\/1\/ran$/.test(s.url)).length, 1);
    assert.equal(r.tries.proveRefused, 2, 'the loop\'s two more asks, each one plain: ' + JSON.stringify(r.tries));
  } finally { await board.close(); }
});

test('#6970: `task told` keeps call()\'s retry (only `ran` asks again on its own): refused once, then recorded', async () => {
  const board = await startBoard({ stopAfterProof: true, answer: () => ({ task: { n: 1 } }) });
  try {
    const r = await run(board.url(), ['task', 'told', 'proj', '1', 'it is done'], { onRefused: () => board.listen() });
    assert.equal(r.code, 0, r.all);
    assert.match(r.out, /Recorded what the person was told about task 1/);
    assert.equal(r.tries.fetchRefused, 1, JSON.stringify(r.tries));
    assert.equal(fetchesOf(r, /\/task\/1\/told$/), 2);
    assert.equal(board.seen.filter((s) => /\/task\/1\/told$/.test(s.url)).length, 1);
  } finally { await board.close(); }
});

test('#6970: a refused retry stays inside the caller\'s time: when the pause would leave less than a second, no pause and no second try', async () => {
  const port = await freePort();
  // A pause longer than the request's whole bound: the old order paused first and overran the bound by the pause.
  const t0 = Date.now();
  const r = await run('http://127.0.0.1:' + port, ['room', 'proj'], { env: { KOSMOS_RETRY_PAUSE_MS: '60000' } });
  const took = Date.now() - t0;
  assert.equal(r.code, 1, r.all);
  assert.equal(r.tries.prove, 1, JSON.stringify(r.tries));
  assert.ok(took < 5000, 'it waited for a try it would not make: ' + took + ' ms');
  assert.match(r.err, /^Kosmos did not take the connection/m, r.all);
});

/* With a 1 s bound the budget rule already leaves no room for a second try unless the refusal took 0 ms, so this arm
   checks the outcome; `once: true` on the hooks is the guard for that edge, as the Mac's _KOSMOS_CURL_ONCE is. */
test('#6970: the short-wait hooks make one try and keep their short wait (the outcome; `once` guards the 0 ms edge)', async () => {
  const port = await freePort();
  for (const argv of [['file-notices', '--hook'], ['away', '--hook']]) {
    const t0 = Date.now();
    const r = await run('http://127.0.0.1:' + port, argv, { env: { KOSMOS_RETRY_PAUSE_MS: '0' } });
    assert.equal(r.tries.prove + r.tries.fetchRefused, 1, argv.join(' ') + ': ' + JSON.stringify(r.tries));
    assert.ok(Date.now() - t0 < 1000, argv.join(' ') + ' kept its short wait');
  }
});

test('#6970: connect, refused twice, says the passing-problem words, never "Is it running?" (it went round ctx.unreachable)', async () => {
  const port = await freePort();
  const out = [], err = [];
  const code = await cli.main(['connect', 'brave-search'], {
    env: { KOSMOS_AGENT_TOKEN: AGENT, KOSMOS_RETRY_PAUSE_MS: '0' }, url: 'http://127.0.0.1:' + port,
    out: (x) => out.push(x), err: (x) => err.push(x),
    readStdin: async () => ({ text: 'svc-key-6970', ended: true }),
  });
  const all = out.concat(err).join('\n');
  assert.equal(code, 1, all);
  assert.match(all, /did not connect brave-search and nothing was sent/, all);
  assert.doesNotMatch(all, /Is it running/, all);
});

test('#6970: refused twice with nothing seen listening says so (the netstat reading through the listening seam, on any OS)', async () => {
  const port = await freePort();
  const r = await run('http://127.0.0.1:' + port, ['room', 'proj'], { listening: () => false });
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, new RegExp('^Kosmos did not take the connection and we could not see anything listening at http://127\\.0\\.0\\.1:' + port + ', so we did not read that room and nothing was sent\\. If Kosmos is restarting, try again in a moment\\.$', 'm'), r.all);
  // CONTROL: something seen listening gives the busy words.
  const busy = await run('http://127.0.0.1:' + port, ['room', 'proj'], { listening: () => true });
  assert.match(busy.err, /^Kosmos did not take the connection, so we did not read that room and nothing was sent\. This is usually a passing/m, busy.all);
});

test('#6970: listeningOn reads netstat\'s listening rows by their zero foreign address, in any language', () => {
  const table = [
    '',
    'Active Connections',
    '',
    '  Proto  Local Address          Foreign Address        State',
    '  TCP    0.0.0.0:135            0.0.0.0:0              ABH\u00d6REN',
    '  TCP    127.0.0.1:16180        127.0.0.1:50123        HERGESTELLT',
    '  TCP    127.0.0.1:50123        127.0.0.1:16180        HERGESTELLT',
    '  TCP    [::]:445               [::]:0                 ABH\u00d6REN',
    '  UDP    0.0.0.0:16181          *:*',
    '  TCP    127.0.0.1:16182        0.0.0.0:0              ABH\u00d6REN',
    '  TCP    [::1]:16183            [::]:0                 ABH\u00d6REN',
    '  TCP    [fe80::1%12]:16184     [::]:0                 ABH\u00d6REN',
    '  TCP    127.0.0.1:16185        127.0.0.1:50999        WARTEND',
    '  TCP    127.0.0.1:50998        127.0.0.1:16186        WARTEND',
  ].join('\r\n');
  const ask = (port, extra) => cli.listeningOn('http://127.0.0.1:' + port, { platform: 'win32', env: { SystemRoot: 'C:\\Windows' }, run: () => table, ...(extra || {}) });
  assert.equal(ask(135), true, 'an IPv4 listener, its state word translated');
  assert.equal(ask(445), true, 'an IPv6 listener');
  assert.equal(ask(16180), false, 'connections on the port are not a listener');
  assert.equal(ask(16181), false, 'a UDP socket is not a listener');
  assert.equal(ask(13), false, 'a port that only ends the same way (135) is not this one');
  assert.equal(ask(16182), true, 'a board bound to 127.0.0.1 only');
  assert.equal(ask(16183), true, 'a board bound to [::1]');
  assert.equal(ask(16184), true, 'an IPv6 listener with a zone id');
  assert.equal(ask(16185), false, 'a TIME_WAIT row on the port is not a listener');
  assert.equal(ask(16186), false, 'the port only as a FOREIGN port is not a listener here');
  assert.equal(cli.listeningOn('http://127.0.0.1', { platform: 'win32', env: { SystemRoot: 'C:\\Windows' }, run: () => '  TCP    0.0.0.0:80   0.0.0.0:0   LISTENING' }), true, 'a url with no port reads port 80');
  assert.equal(ask(135, { run: () => { throw new Error('ENOENT'); } }), null, 'no netstat: cannot tell');
  assert.equal(ask(135, { platform: 'darwin' }), null, 'not Windows: cannot tell');
  let called = null;
  ask(135, { run: (file, args) => { called = { file, args }; return table; } });
  assert.deepEqual(called, { file: 'C:\\Windows\\System32\\netstat.exe', args: ['-a', '-n'] }, 'by its full path, never one found on PATH');
});
