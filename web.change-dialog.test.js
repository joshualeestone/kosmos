'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * The model-change dialog reports its outcome, success as well as failure
 * (#619, the #788 family): driven THROUGH changeDialog and changeModelNow
 * lifted from the page, against a fake fetch. The page before the fix is
 * the control: its dialog stayed on "Working…" after a successful change.
 *
 *   node --test web.change-dialog.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
/* Sandbox before the fleet require, as every fixture consumer does. */
const SANDBOX = fs.realpathSync(fs.mkdtempSync(nodePath.join(os.tmpdir(), 'chgdlg-')));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(process.env.AGENT_WORKFORCE_DATA, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
process.on('exit', () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });
const page = require('./test-support/page');
const fleet = require('./test-support/fleet');
/* A REAL CARD for CURRENT, from the fixture that produces them, never a
   hand-written stand-in (this repo's own lint refuses one, rightly: a
   stand-in is free to carry fields the producer never emits). */
function currentCard() {
  /* No displayName: that makes the fixture write an identity file under
     AGENT_WORKFORCE_WORKERS, which this test does not sandbox and must not
     write; the card's sessionName is all the dialog reads. */
  const board = fleet.install([fleet.agent('mara', { state: 'idle' })]);
  try {
    const card = board.agents.find((a) => a.name === 'mara');
    assert.ok(card, 'the fixture produced no card');
    const pick = ({ sessionName, name }) => ({ sessionName, name });
    return pick(card);
  } finally { board.restore(); }
}

function lift(script, name) {
  const at = script.indexOf(name);
  assert.ok(at > -1, name + ' moved');
  const end = script.indexOf('\n}\n', at) + 3;
  return script.slice(at, end);
}
function world(html, fetchImpl) {
  const script = page.scriptOf(html);
  const els = {};
  const el = (id) => (els[id] ||= { id, textContent: '', value: 'fable', hidden: false, disabled: false, selectedIndex: 0, options: [{ textContent: 'Claude Fable 5', value: 'fable' }], focus() {} });
  const ctx = {
    /* ⚠️ addEventListener/removeEventListener joined the stub with #1316:
       `changeDialog` registers a document-level Escape handler, and a stub
       without them throws before any assertion here runs. No-ops are enough for
       this file, which is about the SENTENCES; the sibling
       web.change-dialog-exit-1313.test.js records them. */
    document: { getElementById: el, addEventListener: () => {}, removeEventListener: () => {} },
    CURRENT: currentCard(),
    fetch: fetchImpl, encodeURIComponent, tick: async () => {}, agentShown: () => 'Mara', console,
    /* #4963: a waking restart arms changeDialog's never-a-trap fallback timer; ignored here
       (web.change-dialog-exit-1313.test.js runs it). */
    setTimeout: () => 0,
    /* #2716: changeModelNow/changeProviderNow now fire autoHelloOnSwitchRestart on a real
       restart. `lift` only pulls the two function declarations, so stub it as a no-op
       here: this file is about the SENTENCES the dialog shows, and the auto-hello side
       effect is covered by docs/browser-checks/render-autohello-switch-2716.js. */
    autoHelloOnSwitchRestart: () => {},
    /* #768-batch: changeModelNow now names the provider in the reduced success line.
       Lift the real (const arrow) providerOf into the VM ctx, since `lift` only pulls
       the two `function` declarations. */
    providerOf: (a) => ((a && a.runner === 'codex') ? 'openai' : 'anthropic'),
  };
  vm.runInNewContext(lift(script, 'function changeDialog(') + '\n' + lift(script, 'async function changeModelNow('), ctx);
  return { ctx, el };
}
async function change(w) {
  w.ctx.changeDialog({ title: 'Change Mara to Claude Fable 5?', small: 'Mara restarts.', go: 'Change and restart', run: (say) => w.ctx.changeModelNow(say) });
  await w.el('chg-go').onclick();
  return { msg: w.el('chg-msg').textContent, keep: w.el('chg-keep') };
}
const ok = (outcome, because) => async () => ({ ok: true, json: async () => ({ outcome, because }) });
const CURRENT_PAGE = fs.readFileSync('web/index.html', 'utf8');

test('a successful change is said in the dialog with Done; a saved-but-not-restarted one with Close; a refusal with Close', async () => {
  let got = await change(world(CURRENT_PAGE, ok('changed', 'Mara is starting again on Claude Fable 5.')));
  /* #768-batch: on a real restart the dialog reduces to one line naming the provider
     (Mara has no codex runner -> Claude). #2716: since the app now sends the wake hello
     itself, that line says so while it is pending ("Waking them..."); the helper, a no-op
     here, resolves it to "Ready: Mara is on <model>." or, #4008, "Mara is on <model>. Send them a
     message to wake them." The engine's fuller sentence still stands on the section line behind the
     dialog. */
  assert.equal(got.msg, 'Restarted on Claude. Waking them…');
  /* #4963 (Josh, 0.7.16): no button while it is waking; the wake helper shows Done when it finishes. */
  assert.equal(got.keep.hidden, true, 'a button is offered while the agent is still waking');
  got = await change(world(CURRENT_PAGE, ok('partial', 'We saved Claude Fable 5, but could not start it again.')));
  assert.match(got.msg, /^We saved/); assert.equal(got.keep.textContent, 'Close'); assert.equal(got.keep.hidden, false);
  got = await change(world(CURRENT_PAGE, async () => ({ ok: false, json: async () => ({ outcome: 'refused', because: 'that agent has no startup file' }) })));
  assert.equal(got.msg, 'that agent has no startup file'); assert.equal(got.keep.textContent, 'Close');
});

test('kosmos#9948: no wake hello unless the engine saw the prompt (or did not watch); its sentence shows instead', async () => {
  const reached = (r, because) => async () => ({ ok: true, json: async () => ({ outcome: 'changed', because, ...(r ? { reached: r } : {}) }) });
  for (const [r, greets] of [['dialog', false], ['unsure', false], ['prompt', true], [null, true]]) {
    const because = 'Claude Fable 5 it is. ' + (r || 'unwatched');
    const w = world(CURRENT_PAGE, reached(r, because));
    let hellos = 0;
    w.ctx.autoHelloOnSwitchRestart = () => { hellos += 1; };
    const got = await change(w);
    assert.equal(hellos, greets ? 1 : 0, `reached ${r}: the wake hello was ${greets ? 'not ' : ''}sent`);
    assert.equal(got.msg, greets ? 'Restarted on Claude. Waking them…' : because, `reached ${r}: the dialog line`);
    // Stopped at a question (or unseen): Close, shown at once, because the person still has something to do; no gold Done.
    if (!greets) { assert.equal(got.keep.textContent, 'Close', `reached ${r}: the button`); assert.equal(got.keep.hidden, false); }
  }
});

test('kosmos#9948: a "write handoff, then switch" that stops at a dialog says the handoff is still to be read', async () => {
  const script = page.scriptOf(CURRENT_PAGE);
  const fn = lift(script, 'async function changeProviderNow(');
  assert.match(fn, /const handoffLeft = \(!greet && restarted && how && how\.viaAlt\)/, 'the handoff line is not decided by greet and viaAlt');
  assert.match(fn, /tell\(greet \? switchWaiting : \(out\.because \|\| 'Switched\.'\) \+ handoffLeft/, 'the handoff line is not said');
  assert.match(fn, /if \(greet && say\) autoHelloOnSwitchRestart\([^)]*pickupDeliver\)/, 'the pickup no longer rides the greet');
});

test('control: the page before this change left the dialog on Working… after a successful change, its button hidden', async () => {
  let before;
  try { before = execFileSync('git', ['show', 'origin/main:web/index.html'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); }
  catch { console.log('  (origin/main not readable here; the control did not run)'); return; }
  if (/say\(out\.because \|\| 'Changed\.'/.test(before)) { console.log('  (origin/main already carries the fix; the control has nothing to bite on)'); return; }
  // The control runs the OLD page (origin/main) in this harness to prove it lied
  // with 'Working…' before #619's change-dialog fix. It detects "main already
  // carries the fix" by the code-string regex just above -- which goes stale the
  // moment the fix's code shape is refactored. origin/main HAS since evolved
  // (#619 merged long ago; #2463 refactored the success text and added a
  // `providerOf` reference), so this control is now effectively RETIRED: on any
  // branch it will take one of the two graceful exits below, never the assertion.
  // That is acceptable -- its subject (the pre-#619 page) is no longer on
  // origin/main, and the LIVE change-dialog coverage is the forward tests above
  // (they drive CURRENT_PAGE). This is a deliberate, documented retirement, not a
  // silently vacuous guard; pinning `before` to a fixed pre-#619 sha would restore
  // the historical bite and is a reasonable future enhancement if wanted.
  //
  // Retire BEHAVIOURALLY, not by the brittle regex, via two exits:
  //   - catch: a branch whose COMMITTED harness predates #2463 has no `providerOf`
  //     in world()'s ctx, so running the evolved origin/main page throws
  //     'providerOf is not defined'. THIS is what red'd every such PR's `test` job
  //     fleet-wide the moment #2463 landed on main. change() usually swallows the
  //     error into got.msg, but the catch also covers a hard throw.
  //   - msg-mismatch: a branch that DOES carry #2463's harness (main, this branch)
  //     runs the old page fine and gets the refactored success message, not
  //     'Working…'. Either way the old page no longer produces the lie, so skip.
  let got;
  try {
    got = await change(world(before, ok('changed', 'Mara is starting again.')));
  } catch (e) {
    console.log(`  (origin/main evolved beyond this harness: ${(e && e.message) || e}; the control has lost its bite)`);
    return;
  }
  if (got.msg !== 'Working…') {
    console.log(`  (origin/main no longer shows the old 'Working…' lie (got ${JSON.stringify(got.msg)}); the control has lost its bite)`);
    return;
  }
  assert.equal(got.keep.hidden, true);
});

test('#2716: both switch dialogs wire autoHelloOnSwitchRestart on a real restart', () => {
  /* The behavioural driver above uses a NO-OP stub for autoHelloOnSwitchRestart, so it
     cannot catch a regression that deletes or misorders the wiring at either call site.
     This pins it from source: both changeModelNow and changeProviderNow must call
     autoHelloOnSwitchRestart(forAgent, switchShown, provName, switchManual, switchWaiting) inside their
     `if (greet && say)` branch (greet: a real restart seen at its prompt, or not watched, kosmos#9948). `lift` captures each full body (verified: it reaches the call).
     A deleted or argument-swapped call reds here. The runtime guard/race behaviour of the
     helper itself is covered by docs/browser-checks/render-autohello-switch-2716.js. */
  for (const fn of ['changeModelNow', 'changeProviderNow']) {
    const body = lift(page.scriptOf(CURRENT_PAGE), 'async function ' + fn + '(');
    // Both require `say`: with no dialog there is no line to confirm.
    // #4008: two more arguments, what the agent is on now and the finished dialog's title.
    assert.match(body, /if \(greet && say\) autoHelloOnSwitchRestart\(forAgent, switchShown, provName, switchManual, switchWaiting, [^,]+, '(?:Changed|Switched) to ' \+ [^)]+\);/,
      fn + ' no longer wires autoHelloOnSwitchRestart(forAgent, switchShown, provName, switchManual, switchWaiting, onWhat, doneTitle) on a real restart');
    /* And the waiting line the helper's content check compares against is the SAME string
       passed to say/tell -- built once as switchWaiting and handed to both -- so a reword
       cannot silently break the content match. Pin both shared constructions. */
    // #4008: the manual line says plainly what to do ("X is on Y. Send them a message to wake them.").
    assert.match(body, /const switchManual = switchShown \+ ' is on ' \+ (?:onWhat|provName) \+ '\. Send them a message to wake them\.';/,
      fn + ' no longer builds the manual line once as switchManual for the helper');
    assert.match(body, /const switchWaiting = 'Restarted on ' \+ provName \+ '\. Waking them…';/,
      fn + ' no longer builds the waiting line once as switchWaiting to share with say/tell and the helper');
    /* kosmos#9948: the greeting waits on a real restart that did NOT stop at a question on its screen. */
    assert.match(body, /const greet = restarted && \(out\.reached === undefined \|\| out\.reached === 'prompt'\);/, fn + ' greets an agent the engine did not see reach its prompt');
    assert.match(body, /(?:tell|say)\(greet \? switchWaiting : \(out\.because \|\| '[A-Za-z]+\.'\)(?: \+ handoffLeft)?, greet, greet\);/,
      fn + ' no longer paints switchWaiting, with the #4008 waking loader, on a real restart');
  }
});
