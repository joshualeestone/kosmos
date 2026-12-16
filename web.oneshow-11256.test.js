'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11256: a connection that fails moves the first-run page once.
 *   - ChatGPT: status reads go out every 1.2 s, so a slow board leaves two out together. Only an answer about the
 *     sign-in on screen counts; a late one about a sign-in that is over or replaced changes nothing.
 *   - Gemini: a failed press of Show the sign-in window is said by the press's own answer and by the next status read.
 *     Whichever comes first brings it into view; the other does not.
 * The page's own functions, run as written. The scrolling itself is in docs/browser-checks/render-firstrun-reasons-11254.js.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const lift = (head, end) => {
  const at = PAGE.indexOf(head); const to = PAGE.indexOf(end, at);
  assert.ok(at > 0 && to > at, head + ' moved; re-anchor');
  return PAGE.slice(at, to);
};
const turn = () => new Promise((r) => setImmediate(r));

/* One ChatGPT watcher with its status reads held, so a test answers them in the order it wants. */
function watcher(name, end) {
  const reads = []; const moved = []; const connected = []; let tick = null; let resets = 0;
  const line = { className: '', textContent: 'Waiting' };
  const api = new Function('document', 'fetch', 'setInterval', 'frRevealReason', 'connected', 'reset', `
    let ACCT_OPENAI_SUB_SESSION = null, ACCT_OPENAI_SUB_MODE = 'browser', ACCT_OPENAI_SUB_POLL = null, FR_STEP = 5;
    let stops = 0;
    const acctOpenaiSubStop = () => { stops += 1; ACCT_OPENAI_SUB_POLL = null; };
    const acctOpenaiSubReset = reset, frOpenaiSubReset = reset, frOpenaiSubAbort = reset, openaiSubPaintDevice = () => {};
    const acctOpenaiSubConnected = async (a) => connected(a), frOpenaiSubConnected = async (a) => connected(a);
    const acctOpenaiSubView = (s) => (s === 'connected' ? { done: true, ok: true, say: '' }
      : s === 'error' ? { done: true, ok: false, say: 'That sign-in did not finish.' } : { done: false, say: 'Waiting' });
    ${lift('function ' + name + '()', end)}
    return { watch: ${name}, start: (id) => { ACCT_OPENAI_SUB_SESSION = id; }, session: () => ACCT_OPENAI_SUB_SESSION, polling: () => ACCT_OPENAI_SUB_POLL !== null };
  `)({ getElementById: () => line }, (u) => new Promise((answer) => reads.push({ id: u.split('=').pop(), answer })),
    (f) => { tick = f; return 1; }, () => moved.push(line.textContent), (a) => connected.push(a), () => { resets += 1; });
  const answer = async (read, status, body) => { read.answer({ status, ok: status === 200, json: async () => body }); await turn(); };
  return { ...api, tick: () => { tick(); }, reads, moved, connected, line, answer, resets: () => resets };
}
const WATCHERS = [['Settings', 'acctOpenaiSubWatch', '\n/* #2338: the terminal success'], ['first run', 'frOpenaiSubWatch', '\nasync function frOpenaiSubConnected']];

for (const [where, name, end] of WATCHERS) {
  test(`${where}: two ChatGPT reads out together, both failed: said and cleared once`, async () => {
    const w = watcher(name, end); w.start('one'); w.watch(); w.tick(); w.tick();
    await w.answer(w.reads[0], 200, { state: 'error' });
    assert.equal(w.line.textContent, 'That sign-in did not finish.');
    assert.equal(w.resets(), 1);
    w.line.textContent = 'what the person did next';
    await w.answer(w.reads[1], 200, { state: 'error' });
    assert.equal(w.line.textContent, 'what the person did next', 'the late answer wrote over the line');
    assert.equal(w.resets(), 1, 'the late answer cleared the step a second time');
    assert.equal(w.moved.length, where === 'first run' ? 1 : 0, 'the page moved more than once');
  });

  for (const [what, status, body] of [['is gone', 404, {}], ['failed', 200, { state: 'error' }], ['connected', 200, { state: 'connected' }]]) {
    test(`${where}: a late answer that the earlier ChatGPT sign-in ${what} leaves the newer one running`, async () => {
      const w = watcher(name, end); w.start('one'); w.watch(); w.tick();
      w.start('two'); w.watch();
      await w.answer(w.reads[0], status, body);
      assert.equal(w.session(), 'two', 'the newer sign-in was ended');
      assert.equal(w.polling(), true, 'the newer sign-in is no longer followed');
      assert.deepEqual([w.line.textContent, w.resets(), w.moved.length, w.connected.length], ['Waiting', 0, 0, 0]);
      // CONTROL: the same answer about the newer sign-in does end it.
      w.tick(); assert.equal(w.reads[1].id, 'two');
      await w.answer(w.reads[1], status, body);
      assert.equal(w.polling(), false);
    });
  }

  test(`${where}: a sign-in replaced while its answer is still being read`, async () => {
    const w = watcher(name, end); w.start('one'); w.watch(); w.tick();
    let body; w.reads[0].answer({ status: 200, ok: true, json: () => new Promise((r) => { body = r; }) });
    await turn(); w.start('two'); w.watch(); body({ state: 'error' }); await turn();
    assert.equal(w.session(), 'two'); assert.equal(w.line.textContent, 'Waiting');
  });
}

/* The first-run Gemini driver following a sign-in, with the status reads and the Show press answered by hand. */
async function gemini() {
  const els = {}; const moved = []; const shows = []; let wake = null;
  const el = (id) => (els[id] || (els[id] = { id, hidden: false, textContent: '', setAttribute() {}, hasAttribute: () => true, focus() {}, addEventListener() {}, contains: () => false }));
  const s = { state: 'stuck', because: 'Antigravity is showing a step Kosmos does not recognise' };
  const sub = new Function('document', 'fetch', 'setTimeout', 'frRevealReason', 'frCap', `
    let AGY_INSTALLED = null;
    ${lift('const AGY_CONFIRMING_WORDS', 'function agySubDriver(')}
    ${lift('function agySubDriver(', 'const FR_AGY_SUB = ')}
    return agySubDriver('fr-gemini-sub-', () => {});
  `)({ getElementById: el, activeElement: null }, async (u) => (/\/show$/.test(u) ? new Promise((r) => shows.push((b) => r({ json: async () => b })))
    : { json: async () => ({ id: 'a', ...s }) }), (f) => { wake = f; }, () => moved.push(el('fr-gemini-sub-code').textContent), (t) => t.charAt(0).toUpperCase() + t.slice(1));
  sub.signing = true; sub.signinId = 'a'; sub.follow(sub.gen);
  for (let i = 0; i < 5; i++) await turn();
  const settle = async () => { for (let i = 0; i < 5; i++) await turn(); };
  return { sub, s, moved, els,
    read: async () => { const f = wake; wake = null; assert.ok(f, 'the sign-in is no longer followed'); f(); await settle(); },
    press: async () => { sub.showWindow(); await settle(); return async (b) => { shows.shift()(b); await settle(); }; } };
}
const NO_WINDOW = { ok: false, error: 'Kosmos could not open the sign-in window' };
const FAILED = { shown: true, showFailed: true };

test('Gemini: a failed Show press moves the page once, whichever answer comes first, and a second press moves it again', async () => {
  for (const readFirst of [false, true]) {
    const g = await gemini(); assert.equal(g.moved.length, 1, 'the stuck step itself is brought into view');
    const answer = await g.press();
    if (readFirst) { Object.assign(g.s, FAILED); await g.read(); await answer(NO_WINDOW); } else { await answer(NO_WINDOW); Object.assign(g.s, FAILED); await g.read(); }
    await g.read();
    assert.equal(g.moved.length, 2, (readFirst ? 'read first' : 'press first') + ': moved ' + JSON.stringify(g.moved));
    assert.match(g.moved[1], /could not open the sign-in window\. Try Show/);
    await (await g.press())(NO_WINDOW); await g.read();
    assert.equal(g.moved.length, 3, 'a second failed press was not brought into view, or was twice');
  }
});

test('Gemini: a Show press the board never answers, with the stuck step still there, moves the page once', async () => {
  const g = await gemini();
  await (await g.press())(null); await g.read(); await g.read();
  assert.equal(g.moved.length, 2, JSON.stringify(g.moved));
});

test('Gemini: a second press refused for another reason is brought into view again', async () => {
  const g = await gemini(); const other = { ok: false, error: 'there is no sign-in to show' };
  for (const moves of [2, 3]) { await (await g.press())(other); await g.read(); assert.equal(g.moved.length, moves, JSON.stringify(g.moved)); }
});

for (const [state, said] of [['failed', /did not finish/], ['done', /^Ready\./]]) {
  test(`Gemini: the sign-in ends (${state}) while Show is still out: the late failure does not write over it`, async () => {
    const g = await gemini(); const answer = await g.press();
    Object.assign(g.s, { state, because: 'the sign-in did not finish' }); await g.read();
    const line = g.els['fr-gemini-sub-code']; const go = g.els['fr-gemini-sub-go'];
    const was = [line.textContent, go.hidden, g.moved.length]; assert.match(line.textContent, said);
    await answer(NO_WINDOW);
    assert.deepEqual([line.textContent, go.hidden, g.moved.length], was);
  });
}

test('Gemini: Stop pressed while Show is still out: its failure says and moves nothing; a new wait starts fresh', async () => {
  const g = await gemini();
  const answer = await g.press();
  g.sub.leave(); const said = g.els['fr-gemini-sub-code'].textContent;
  await answer(NO_WINDOW);
  assert.equal(g.moved.length, 1); assert.equal(g.els['fr-gemini-sub-code'].textContent, said);
  g.sub.signing = true; g.sub.signinId = 'a'; g.sub.follow(g.sub.gen); for (let i = 0; i < 5; i++) await turn();
  assert.equal(g.moved.length, 2, 'the same reason in a new sign-in was not brought into view');
});
