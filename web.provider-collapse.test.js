'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * Josh, 2026-08-26 item 7, from a live run: "when I opened the ChatGPT one, it
 * should have automatically collapsed the Claude one but it left the Claude one
 * open."
 *
 * ⚠️ WHAT THIS COVERS AND WHAT IT DOES NOT, said here rather than implied.
 * The helper is DRIVEN for real against a DOM stand-in, so its behaviour is
 * tested. The WIRING -- that both openers call it -- is asserted against the
 * source, because running either opener whole would drag in the confirm
 * sentence, the poll and the paint. Two halves, two methods, and the weaker
 * one is named.
 *
 *   node --test web.provider-collapse.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const PAGE = fs.readFileSync('web/index.html', 'utf8');
const SCRIPT = PAGE.slice(PAGE.lastIndexOf('<script>') + 8, PAGE.lastIndexOf('</script>'));

function world(claudeOpen, openaiOpen) {
  const els = {
    'fr-claude-confirm': { hidden: !claudeOpen },
    'fr-openai-flow': { hidden: !openaiOpen },
    'fr-openai-confirm': { hidden: true },
    // #2621: OpenAI's panel now also has a picker and a subscription step.
    'fr-openai-pick': { hidden: true },
    'fr-openai-sub-step': { hidden: true },
    'fr-openai-connect': { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } },
  };
  const closed = [];
  const aborted = [];
  const lift = (name) => { const src = SCRIPT.slice(SCRIPT.indexOf('function ' + name + '(')); return src.slice(0, src.indexOf('\n}\n') + 3); };
  const body = lift('frProviderPressed') + lift('frCollapseProviders');
  assert.ok(body.includes('frCollapseProviders'), 'the helper moved; re-anchor this test');
  const ctx = {
    document: { getElementById: (id) => els[id] || null },
    frClaudeConfirmClose: () => { closed.push('claude'); els['fr-claude-confirm'].hidden = true; },
    // #2621: collapsing OpenAI must ABORT any in-flight ChatGPT sign-in (stop poll +
    // clear session + reset). Stubbed so the isolated helper runs and the call is observable.
    frOpenaiSubAbort: () => { aborted.push(true); },
    console,
  };
  vm.runInNewContext(body, ctx);
  return { ctx, els, closed, aborted };
}

test('opening OpenAI collapses an open Claude panel', () => {
  const w = world(true, false);
  w.ctx.frCollapseProviders('openai');
  assert.equal(w.els['fr-claude-confirm'].hidden, true, 'the Claude panel stayed open');
  assert.deepEqual(w.closed, ['claude'],
    'it hid Claude directly instead of using frClaudeConfirmClose, so FR_CONFIRM_OPENER '
    + 'and aria-expanded are left claiming a panel nobody has open');
});

test('opening Claude collapses an open OpenAI panel, and resets its aria-expanded', () => {
  const w = world(false, true);
  w.ctx.frCollapseProviders('claude');
  assert.equal(w.els['fr-openai-flow'].hidden, true, 'the OpenAI panel stayed open');
  assert.equal(w.els['fr-openai-connect'].attrs['aria-expanded'], 'false',
    'the OpenAI button still says aria-expanded=true for a panel that is now closed');
});

test('opening Claude also collapses GPT\'s CONFIRM panel, not just its key form', () => {
  /* ⚠️ GPT gained a second panel (the prerequisite confirm) an hour after this
     helper was written. A collapse that knew only about the key form left the
     confirm open under Claude's -- the exact thing this exists to prevent,
     reintroduced by the change that added the panel. */
  const w = world(false, false);
  w.els['fr-openai-confirm'].hidden = false;
  w.ctx.frCollapseProviders('claude');
  assert.equal(w.els['fr-openai-confirm'].hidden, true, "GPT's confirm panel stayed open");
  assert.equal(w.els['fr-openai-connect'].attrs['aria-expanded'], 'false');
});

test('#2621: opening Claude also collapses GPT\'s PICKER and SUBSCRIPTION step, and aborts an in-flight sign-in', () => {
  /* ⚠️ GPT gained TWO more panels (#2621: the subscription-vs-key picker and the
     subscription step). A collapse that knew only about confirm+key left them open
     under Claude's -- and a running ChatGPT sign-in kept polling. Both must go. */
  const w = world(false, false);
  w.els['fr-openai-pick'].hidden = false;         // picker open with a sign-in in flight
  w.ctx.frCollapseProviders('claude');
  assert.equal(w.els['fr-openai-pick'].hidden, true, "GPT's picker stayed open under Claude's panel");
  assert.deepEqual(w.aborted, [true], 'collapsing OpenAI did not abort the in-flight ChatGPT sign-in (leaked poll)');
  assert.equal(w.els['fr-openai-connect'].attrs['aria-expanded'], 'false');
});

test('#2621: it does NOT abort when there was nothing open to collapse', () => {
  // No OpenAI panel open -> shut stays false -> no needless abort (idempotent).
  const w = world(false, false);
  w.ctx.frCollapseProviders('claude');
  assert.deepEqual(w.aborted, [], 'aborted a sign-in when no OpenAI panel was even open');
});

test('it never closes the panel it was asked to keep', () => {
  const a = world(true, false);
  a.ctx.frCollapseProviders('claude');
  assert.equal(a.els['fr-claude-confirm'].hidden, false, 'it closed the panel being opened');
  assert.deepEqual(a.closed, [], 'it called Claude close on the panel it was keeping');

  const b = world(false, true);
  b.ctx.frCollapseProviders('openai');
  assert.equal(b.els['fr-openai-flow'].hidden, false, 'it closed the panel being opened');
});

test('a panel that is already shut is not closed again', () => {
  // frClaudeConfirmClose restores aria-expanded on whichever button opened the
  // panel. Calling it for a panel nobody opened moves that state for no reason.
  const w = world(false, false);
  w.ctx.frCollapseProviders('openai');
  assert.deepEqual(w.closed, [], 'it closed an already-closed Claude panel');
});

test('kosmos#11324: a press passes by an earlier one whose form is still on its way, and Claude\'s closes Meta\'s form', () => {
  const w = world(false, false);
  const calls = [];
  w.ctx.frMuseCollapse = () => calls.push('muse');
  w.ctx.frCollapseProviders('openai');
  const mine = w.ctx.frCollapseProviders.seq;
  assert.deepEqual([w.ctx.frCollapseProviders.opening, calls.length], [true, 0], 'another provider\'s form is on its way; Meta\'s is left alone');
  w.ctx.frCollapseProviders('claude');
  assert.notEqual(w.ctx.frCollapseProviders.seq, mine, 'ChatGPT\'s press cannot tell that it was passed by');
  assert.deepEqual([w.ctx.frCollapseProviders.opening, calls.length], [false, 1], 'Claude\'s press closes Meta\'s form, and no other form is on its way');
});

test('kosmos#11324: a ChatGPT sign-in under way is left alone when the press says so, and the next press forgets that', () => {
  const w = world(false, false);
  w.els['fr-openai-sub-step'].hidden = false;
  w.ctx.frCollapseProviders('claude', true);
  assert.deepEqual([w.els['fr-openai-sub-step'].hidden, w.aborted.length, w.ctx.frCollapseProviders.left], [false, 0, true], 'the sign-in was closed or stopped');
  w.ctx.frCollapseProviders('google');
  assert.deepEqual([w.els['fr-openai-sub-step'].hidden, w.aborted.length, w.ctx.frCollapseProviders.left], [true, 1, false], 'another provider\'s press must still close and stop it');
});

test('both openers actually call it (source, and this is the weaker half)', () => {
  const claude = SCRIPT.slice(SCRIPT.indexOf('function frClaudeConfirmOpen(opener) {'));
  assert.match(claude.slice(0, 700), /frCollapseProviders\('claude'[,)]/,
    'the Claude opener does not collapse the others');
  const openai = SCRIPT.slice(SCRIPT.indexOf("document.getElementById('fr-openai-connect').addEventListener"));
  assert.match(openai.slice(0, 400), /frCollapseProviders\('openai'\)/,
    'the OpenAI opener does not collapse the others');
});

test('kosmos#11424: Claude\'s Connect asks whether a ChatGPT sign-in is under way, and the reveal asks whether that press left it open', async () => {
  const lift = (name, head = 'function ') => { const src = SCRIPT.slice(SCRIPT.indexOf(head + name + '(')); return src.slice(0, src.indexOf('\n}\n') + 3); };
  const start = lift('frConnectStart', 'async function ');
  assert.ok(start.startsWith('async function frConnectStart('), 'frConnectStart moved; re-anchor this test');
  for (const running of [true, false]) {
    const calls = [];
    const ctx = {
      FR_CONN_CONFIRMED: false, frClaudeInstallNeeded: () => false, frClaudeConfirmOpen() {},
      frCollapseProviders: (...a) => calls.push(a), frOpenaiSubRunning: () => running, frConnectStartConfirmed: async () => 'started',
    };
    vm.runInNewContext(start + '\nthis.go = frConnectStart;', ctx);
    assert.equal(await ctx.go({}), 'started');
    assert.deepEqual(calls, [['claude', running]], running
      ? 'a ChatGPT sign-in under way: Claude\'s Connect must tell the collapse to leave it alone'
      : 'CONTROL: nothing under way, the collapse is told so');
  }
  const reveal = lift('frRevealClaude');
  for (const left of [true, false]) {
    const seen = { moves: 0, held: 0 };
    const ctx = {
      frLeftSignIn: () => left, frClaudeOwnCode: () => false, frMayMoveToClaude: () => false, FR_CONN_LAST: 'signin-awaiting-code|',
      frOwesClaude() {}, frConnRevealCode: () => { seen.moves += 1; }, frHoldClaude: () => { seen.held += 1; },
    };
    vm.runInNewContext(reveal + '\nthis.go = frRevealClaude;', ctx);
    ctx.go();
    assert.deepEqual(seen, left ? { moves: 1, held: 0 } : { moves: 0, held: 1 }, left
      ? 'the sign-in left open by Claude\'s own press holds nothing back: the code step comes into view'
      : 'CONTROL: another form open and nothing left by that press, the box is held back');
  }
});

test('kosmos#11424: a ChatGPT sign-in started again by its own button is not one Claude\'s press left alone', async () => {
  const src = SCRIPT.slice(SCRIPT.indexOf('async function frOpenaiSubStart(')); const start = src.slice(0, src.indexOf('\n}\n') + 3);
  assert.ok(start.startsWith('async function frOpenaiSubStart('), 'frOpenaiSubStart moved; re-anchor this test');
  const ctx = {
    document: { getElementById: () => null }, frOpenaiSubAbort: { seq: 1 }, frRevealReason() {}, frOpenaiSubShowStart() {}, frOpenaiSubWatch() {},
    fetch: async () => ({ ok: true, json: async () => ({ sessionId: 's2', mode: 'browser' }) }), ACCT_OPENAI_SUB_SESSION: null, ACCT_OPENAI_SUB_MODE: null,
  };
  vm.runInNewContext(start + '\nfunction frCollapseProviders() {}\nfrCollapseProviders.left = true;\nthis.go = frOpenaiSubStart; this.mark = () => frCollapseProviders.left;', ctx);
  assert.equal(ctx.mark(), true, 'precondition: the earlier press left its mark');
  await ctx.go();
  assert.equal(ctx.mark(), false, 'the new sign-in kept the mark of a press made before it, so Claude\'s box would move the page while the person is in ChatGPT\'s step');
});

test('kosmos#11424: the download question leaves a ChatGPT sign-in under way alone, as Claude\'s Connect does', () => {
  const src = SCRIPT.slice(SCRIPT.indexOf('function frClaudeConfirmOpen(')); const open = src.slice(0, src.indexOf('\n}\n') + 3);
  assert.ok(open.startsWith('function frClaudeConfirmOpen('), 'frClaudeConfirmOpen moved; re-anchor this test');
  for (const running of [true, false]) {
    const calls = [];
    const el = () => ({ hidden: true, setAttribute() {}, focus() {} });
    const ctx = { document: { getElementById: el }, frCollapseProviders: (...a) => calls.push(a), frOpenaiSubRunning: () => running,
      frClaudeConfirmSentence: () => '', FR_CONFIRM_OPENER: null };
    vm.runInNewContext(open + '\nthis.go = frClaudeConfirmOpen;', ctx);
    ctx.go();
    assert.deepEqual(calls, [['claude', running]], running
      ? 'the download question stopped a ChatGPT sign-in under way'
      : 'CONTROL: nothing under way, the collapse is told so');
  }
});

test('kosmos#11424: Gemini\'s or Grok\'s Connect overtaken by a later press during its read opens nothing and closes what it started', async () => {
  const lift = (head) => { const src = SCRIPT.slice(SCRIPT.indexOf(head)); return src.slice(0, src.indexOf('\n}\n') + 3); };
  const connect = lift('async function frKeyedConnect('), answered = lift('function frProviderAnswered(');
  assert.ok(connect.startsWith('async function frKeyedConnect(') && answered.startsWith('function frProviderAnswered('), 'moved; re-anchor this test');
  for (const overtaken of [true, false]) {
    let read; const collapsed = [];
    const el = () => ({ setAttribute() {}, classList: { contains: () => false }, textContent: '', hidden: false });
    const ctx = {
      frK: el, frKeyedOpenNow: () => false, FR_KEYED_GEN: 0, FR_KEYED_KEY_NEEDS_INSTALL: { grok: 'unset' }, FR_KEYED_DOWNLOADED: {},
      keyedRunnerInfo: () => new Promise((r) => { read = r; }), agyAsk: async () => {}, requestAnimationFrame() {}, frPayClaude() {},
    };
    vm.runInNewContext(`${connect}\n${answered}\nfunction frCollapseProviders() { frCollapseProviders.seq = (frCollapseProviders.seq || 0) + 1; }
      function frKeyedCollapse(w) { collapsed.push(w); FR_KEYED_GEN += 1; }
      this.go = frKeyedConnect; this.press = frCollapseProviders;`, Object.assign(ctx, { collapsed }));
    const run = ctx.go('grok').catch(() => {});   // past the guard it goes on into the form, which this stand-in does not draw
    if (overtaken) ctx.press('meta');
    read({});
    await run;
    if (overtaken) {
      assert.deepEqual([collapsed, ctx.FR_KEYED_KEY_NEEDS_INSTALL.grok], [['grok'], 'unset'], 'overtaken: it closes its own panel and opens nothing');
    } else {
      assert.deepEqual([collapsed, ctx.FR_KEYED_KEY_NEEDS_INSTALL.grok], [[], false], 'CONTROL: still the last press, it goes on to open the form');
    }
  }
});
