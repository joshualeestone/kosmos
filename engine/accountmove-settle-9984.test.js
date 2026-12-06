'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9984: an account move said "it will look idle until you say something to it" the moment the restart was sent,
 * while the new session can sit at a Claude Code startup question. The move now watches each new session (deps.settle,
 * the board's #9948 watch) before it says how the move went. Driven with its dependencies stated, as
 * accountmove-handoff-9010.test.js is: a fake restart and a fake watch the test controls.
 *
 *   node --test engine/accountmove-settle-9984.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const accountmove = require('./accountmove');
const switchsettle = require('./switchsettle');

const REFUSED = 'refused-by-create';
const RESTARTED = 'restarted-by-remove';
const tick = () => new Promise((r) => setImmediate(r));
const until = async (f, ms = 3000) => { const end = Date.now() + ms; while (!f()) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 5)); } };
const IDLE = 'It is starting again, and it will look idle until you say something to it.';
const DIALOG = { at: 'dialog', because: 'it is asking whether to keep its old setting', evidence: 'Autocompact' };
const UNSURE = { at: 'unsure', seconds: 25 };

function deps({ settle, handoff, restart } = {}) {
  const events = [], held = new Set();
  return {
    events, held,
    hold: (names) => names.forEach((n) => held.add(n)),
    release: (name) => held.delete(name),
    setAccount: () => ({ outcome: 'changed', account: { email: 'spare@example.com' } }),
    REFUSED,
    moveRefusal: () => null,
    forget: () => {},
    restartAsync: restart || (async (name) => { events.push(['restart', name]); return { outcome: RESTARTED, steps: [] }; }),
    RESTARTED,
    ...(settle ? { settle: settle(events) } : {}),
    ...(handoff ? { handoffFirst: handoff(events) } : {}),
  };
}
const moved = async (d, names = ['al']) => {
  const out = accountmove.start({ dir: '/acct/spare', names }, d);
  await out.done; await tick(); await tick();
  return { out, agents: accountmove.read(out.body.id).agents };
};

test.afterEach(() => accountmove.resetForTests());

/* ---- the sentence ---- */

const WROTE = { account: { name: 'Spare' } };
const say = (settled, handoff = null, wrote = WROTE, back = { outcome: RESTARTED }) => accountmove.sentence('al', wrote, back, RESTARTED, handoff, settled).because;

test('a new session at a startup question: the move says it stopped there, in the switch\'s own words, never "idle"', () => {
  const got = say(DIALOG);
  assert.equal(got, 'al runs on Spare now. ' + switchsettle.startWords(DIALOG) + ' Everything it has done comes with it.');
  assert.match(got, /stopped at a question: it is asking whether to keep its old setting\./);
  assert.match(got, /answer it in its terminal/);
  assert.doesNotMatch(got, /look idle/);
});

test('a new session not seen at its prompt in time: said as that, never "idle"', () => {
  const got = say(UNSURE);
  assert.match(got, /Kosmos did not see it reach its prompt within 25 seconds, so look at it before you send it anything\./);
  assert.doesNotMatch(got, /look idle/);
});

test('CONTROL: no question (a prompt, or nothing watched) keeps the old words, byte for byte', () => {
  const old = 'al runs on Spare now. ' + IDLE + ' Everything it has done comes with it.';
  assert.equal(say(null), old);
  assert.equal(say(undefined), old);
  assert.equal(say({ at: 'prompt' }), old);
  assert.equal(accountmove.sentence('al', WROTE, { outcome: RESTARTED }, RESTARTED).because, old, 'the four-argument call every older caller makes');
  assert.equal(say({ at: 'something-else' }), old, 'an answer the move does not know is not worded as a stop');
});

test('a per-home move (Codex) words the stop the same way and keeps its own history sentence', () => {
  const codex = { account: { name: 'Spare', provider: 'openai' } };
  assert.equal(say(DIALOG, null, codex), 'al runs on Spare now. ' + switchsettle.startWords(DIALOG)
    + ' Its files and projects come with it; its earlier Codex chat stays with the account it was on.');
  assert.equal(say(null, null, codex), 'al runs on Spare now. ' + IDLE
    + ' Its files and projects come with it; its earlier Codex chat stays with the account it was on.');
});

test('a restart that did not happen is worded as before, whatever the watch says', () => {
  const back = { outcome: 'partial', because: 'its window did not close.' };
  assert.equal(say(DIALOG, null, WROTE, back), say(null, null, WROTE, back));
  assert.match(say(DIALOG, null, WROTE, back), /^We saved Spare, but could not start it again: its window did not close\./);
});

test('with a handoff: a stop at a question does not promise the pickup; a pickup that landed drops the stop', () => {
  const pending = say(DIALOG, { asked: true, saved: true });
  assert.doesNotMatch(pending, /picks up from its handoff once its new session is up/, 'a pickup cannot be typed into a question');
  assert.match(pending, /stopped at a question/);
  assert.match(pending, / It wrote a handoff first\.$/);
  const missed = say(DIALOG, { asked: true, saved: true, pickup: false });
  assert.match(missed, /stopped at a question/);
  assert.match(missed, /we could not point its new session at it: tell it to read its handoff\.$/);
  // The pickup is typed at the prompt, after the watch: by then the watch's "question" is old news.
  const landed = say(DIALOG, { asked: true, saved: true, pickup: true });
  assert.doesNotMatch(landed, /stopped at a question/);
  assert.match(landed, /picks up from its handoff once its new session is up\..* its new session is pointed at it\.$/);
});

/* ---- the move ---- */

test('the move reads the pane BEFORE the restart, watches after it, and says where the new session stopped', async () => {
  const d = deps({ settle: (events) => ({
    before: (n) => { events.push(['before', n]); return { target: n + ':0.0', pid: '100' }; },
    after: async (watch, back) => { events.push(['after', watch.target, watch.pid, back.outcome]); return DIALOG; },
  }) });
  const { agents } = await moved(d);
  assert.deepEqual(d.events, [['before', 'al'], ['restart', 'al'], ['after', 'al:0.0', '100', RESTARTED]]);
  assert.equal(agents[0].outcome, 'changed', 'the move itself went through');
  assert.equal(agents[0].reached, 'dialog', 'the record says where it got to, for the page');
  assert.match(agents[0].because, /stopped at a question: it is asking whether to keep its old setting\./);
  assert.doesNotMatch(agents[0].because, /look idle/);
  assert.equal(agents[0].settled, undefined, 'the watch\'s evidence (a line of the agent\'s screen) is not in the record a page reads');
});

test('CONTROL: a move whose new session reaches its prompt says the old words, and the record says prompt', async () => {
  // `before` answers a promise here, as the board's does (its reads run off the board's thread).
  const d = deps({ settle: () => ({ before: async () => ({ target: 't', pid: '1' }), after: async () => ({ at: 'prompt' }) }) });
  const { agents } = await moved(d);
  assert.equal(agents[0].reached, 'prompt');
  assert.ok(agents[0].because.includes(IDLE), agents[0].because);
});

test('CONTROL: a move with no watch (no settle dep) says the old words and records no reached', async () => {
  const { agents } = await moved(deps());
  assert.ok(agents[0].because.includes(IDLE), agents[0].because);
  assert.equal('reached' in agents[0], false);
});

test('an agent with nothing to watch (before answers null) is not watched: old words, no reached', async () => {
  let after = 0;
  const d = deps({ settle: () => ({ before: () => null, after: async () => { after += 1; return DIALOG; } }) });
  const { agents } = await moved(d);
  assert.equal(after, 0);
  assert.ok(agents[0].because.includes(IDLE));
  assert.equal('reached' in agents[0], false);
});

test('the agent stays pending while its new session is watched, so no read calls it ready early', async () => {
  let answer = null;
  const d = deps({ settle: () => ({ before: () => ({ target: 't', pid: '1' }), after: () => new Promise((r) => { answer = r; }) }) });
  const out = accountmove.start({ dir: '/acct/spare', names: ['al'] }, d);
  await until(() => answer !== null);
  const during = accountmove.read(out.body.id).agents[0];
  assert.equal(during.outcome, 'pending');
  assert.equal(during.because, undefined, 'no sentence before the watch answers');
  assert.equal(accountmove.busy(), true);
  answer(UNSURE);
  await out.done;
  const a = accountmove.read(out.body.id).agents[0];
  assert.equal(a.reached, 'unsure');
  assert.match(a.because, /did not see it reach its prompt within 25 seconds/);
});

test('a restart that did not happen is not watched', async () => {
  let after = 0;
  const d = deps({ restart: async () => ({ outcome: 'partial', because: 'its window did not close.', steps: [] }),
    settle: () => ({ before: () => ({ target: 't', pid: '1' }), after: async () => { after += 1; return DIALOG; } }) });
  const { agents } = await moved(d);
  assert.equal(after, 0, 'watched a session that never restarted');
  assert.equal(agents[0].outcome, 'partial');
  assert.equal('reached' in agents[0], false);
});

test('review 4: a watch that was tried and failed is "not seen at its prompt", never "ready", and never holds the move', async () => {
  const cases = {
    'before throws': { before: () => { throw new Error('tmux'); }, after: async () => ({ at: 'prompt' }) },
    'before rejects': { before: async () => { throw new Error('tmux'); }, after: async () => ({ at: 'prompt' }) },
    'before never answers': { before: () => new Promise(() => {}), after: async () => ({ at: 'prompt' }) },
    'after throws': { before: () => ({ target: 't' }), after: () => { throw new Error('boom'); } },
    'after rejects': { before: () => ({ target: 't' }), after: async () => { throw new Error('boom'); } },
    'after answers nonsense': { before: () => ({ target: 't' }), after: async () => ({ at: 'elsewhere' }) },
    'after answers a string': { before: () => ({ target: 't' }), after: async () => 'prompt' },
    'after never answers': { before: () => ({ target: 't' }), after: () => new Promise(() => {}) },
  };
  for (const [what, settle] of Object.entries(cases)) {
    accountmove.resetForTests();
    const d = { ...deps({ settle: () => settle }), settleCapMs: 40, settleBeforeCapMs: 40 };
    const { agents } = await moved(d);
    assert.deepEqual(d.events, [['restart', 'al']], what + ': a failed watch stopped the restart');
    assert.equal(agents[0].outcome, 'changed', what);
    assert.equal(agents[0].reached, 'unsure', what);
    // A watch that never ran watched for no seconds, so it names none; only a watch that ran to the cap names the cap's.
    if (what === 'after never answers') assert.match(agents[0].because, /Kosmos did not see it reach its prompt within 0 seconds, so look at it before you send it anything\./, what);
    else assert.match(agents[0].because, /^al runs on spare@example\.com now\. It is starting again, but Kosmos could not watch it reach its prompt, so look at it before you send it anything\. /, what + ': ' + agents[0].because);
    if (what !== 'after never answers') assert.doesNotMatch(agents[0].because, /seconds/, what + ': named a time for a watch that never ran');
    assert.doesNotMatch(agents[0].because, /look idle/, what + ': called ready by a watch that saw nothing');
    assert.equal(accountmove.busy(), false, what + ': the move did not end');
    assert.equal(d.held.size, 0, what + ': left an agent held');
  }
});

test('CONTROL: nothing to watch is not a failed watch: the old words, and no reached', async () => {
  const cases = {
    'before answers null (another runner, no window)': { before: () => null, after: async () => DIALOG },
    'before answers undefined': { before: async () => undefined, after: async () => DIALOG },
    'after answers null (the board, for a dry-run restart)': { before: () => ({ target: 't' }), after: async () => null },
    'no after at all (not a watch)': { before: () => ({ target: 't' }) },
  };
  for (const [what, settle] of Object.entries(cases)) {
    accountmove.resetForTests();
    const { agents } = await moved(deps({ settle: () => settle }));
    assert.equal(agents[0].outcome, 'changed', what);
    assert.ok(agents[0].because.includes(IDLE), what + ': ' + agents[0].because);
    assert.equal('reached' in agents[0], false, what);
  }
});

test('several agents: each is watched in its own turn, after its own restart', async () => {
  const d = deps({ settle: (events) => ({
    before: (n) => { events.push(['before', n]); return { target: n }; },
    after: async (w) => { events.push(['after', w.target]); return w.target === 'bo' ? DIALOG : { at: 'prompt' }; },
  }) });
  const { agents } = await moved(d, ['al', 'bo', 'cy']);
  assert.deepEqual(d.events, [['before', 'al'], ['restart', 'al'], ['after', 'al'], ['before', 'bo'], ['restart', 'bo'], ['after', 'bo'],
    ['before', 'cy'], ['restart', 'cy'], ['after', 'cy']]);
  assert.deepEqual(agents.map((a) => [a.name, a.reached]), [['al', 'prompt'], ['bo', 'dialog'], ['cy', 'prompt']]);
  assert.ok(agents[0].because.includes(IDLE));
  assert.match(agents[1].because, /stopped at a question/);
});

test('with a handoff: the pane is read after the handoff wait, and a pickup that lands rewrites the stop away', async () => {
  let land = null;
  const d = deps({
    handoff: (events) => ({
      ask: async (n) => { events.push(['ask', n]); return { asked: true, path: '/h/' + n + '.md', before: {} }; },
      isFresh: () => true,
      pickup: (n) => { events.push(['pickup', n]); return new Promise((r) => { land = r; }); },
      waitMs: 2000, pollMs: 5,
    }),
    settle: (events) => ({ before: (n) => { events.push(['before', n]); return { target: n }; }, after: async () => { events.push(['after']); return DIALOG; } }),
  });
  const { out, agents } = await moved(d);
  assert.deepEqual(d.events, [['ask', 'al'], ['before', 'al'], ['restart', 'al'], ['after'], ['pickup', 'al']]);
  assert.equal(agents[0].reached, 'dialog');
  assert.match(agents[0].because, /stopped at a question/);
  assert.doesNotMatch(agents[0].because, /picks up from its handoff once/);
  land({ ok: true });   // the person answered the question, and the pickup was typed at the prompt
  await until(() => /is pointed at it\.$/.test(accountmove.read(out.body.id).agents[0].because));
  const a = accountmove.read(out.body.id).agents[0];
  assert.doesNotMatch(a.because, /stopped at a question/);
  assert.equal(a.reached, 'prompt');
});

test('with a handoff: a pickup that does not land keeps the stop', async () => {
  const d = deps({
    handoff: () => ({ ask: async (n) => ({ asked: true, path: '/h/' + n + '.md', before: {} }), isFresh: () => true,
      pickup: async () => ({ ok: false }), waitMs: 2000, pollMs: 5 }),
    settle: () => ({ before: () => ({ target: 't' }), after: async () => DIALOG }),
  });
  const { out } = await moved(d);
  await until(() => /tell it to read its handoff\.$/.test(accountmove.read(out.body.id).agents[0].because));
  const a = accountmove.read(out.body.id).agents[0];
  assert.match(a.because, /stopped at a question/);
  assert.equal(a.reached, 'dialog');
});

test('review 3: a Stop pressed while the pane is read before the restart is honoured for that agent: it is not restarted', async () => {
  let answer = null;
  const puts = [];
  const d = { ...deps({ settle: (events) => ({
    before: (n) => { events.push(['before', n]); return new Promise((r) => { answer = r; }); },
    after: async () => { events.push(['after']); return DIALOG; },
  }) }), readAccount: () => '/acct/spare', putBack: (n, dir) => { puts.push([n, dir]); return { outcome: 'changed' }; } };
  const out = accountmove.start({ dir: '/acct/spare', names: ['al', 'bo'] }, d);
  await until(() => answer !== null);
  const stopped = accountmove.stop();
  assert.equal(stopped.status, 200);
  // Review 6: al will be put back, not restarted, so the stop's answer must not name it as "restarting" (waitingFor).
  assert.equal(stopped.body.waitingFor, undefined, 'the stop named an agent as restarting that is only having its pane read');
  assert.equal(accountmove.read(out.body.id).waitingFor, undefined);
  answer({ target: 'al' });
  await out.done;
  assert.deepEqual(d.events, [['before', 'al']], 'restarted or watched after the stop: ' + JSON.stringify(d.events));
  const agents = accountmove.read(out.body.id).agents;
  assert.deepEqual(agents.map((a) => a.outcome === 'changed'), [false, false], JSON.stringify(agents));
  assert.equal(accountmove.busy(), false);
  assert.equal(d.held.size, 0, 'left an agent held');
});

test('CONTROL: the same move with no Stop restarts and watches both', async () => {
  const d = deps({ settle: (events) => ({ before: async (n) => { events.push(['before', n]); return { target: n }; }, after: async () => { events.push(['after']); return { at: 'prompt' }; } }) });
  const { agents } = await moved(d, ['al', 'bo']);
  assert.deepEqual(d.events, [['before', 'al'], ['restart', 'al'], ['after'], ['before', 'bo'], ['restart', 'bo'], ['after']]);
  assert.deepEqual(agents.map((a) => a.outcome), ['changed', 'changed']);
});

test('CONTROL: a Stop pressed during the restart itself still names the agent it waits for', async () => {
  let finish = null;
  const d = { ...deps({ restart: () => new Promise((r) => { finish = r; }),
    settle: () => ({ before: async () => ({ target: 't' }), after: async () => ({ at: 'prompt' }) }) }),
  readAccount: () => '/acct/spare', putBack: () => ({ outcome: 'changed' }) };
  const out = accountmove.start({ dir: '/acct/spare', names: ['al', 'bo'] }, d);
  await until(() => finish !== null);
  assert.equal(accountmove.stop().body.waitingFor, 'al');
  finish({ outcome: RESTARTED, steps: [] });
  await out.done;
});

test('review 6: a dry-run restart is never worded from a failed watch (nothing restarted, so nothing to be unsure about)', async () => {
  const d = deps({ restart: async () => ({ outcome: RESTARTED, dryRun: true, steps: [] }),
    settle: () => ({ before: async () => { throw new Error('the agents could not be read'); }, after: async () => DIALOG }) });
  const { agents } = await moved(d);
  assert.ok(agents[0].because.includes(IDLE), agents[0].because);
  assert.equal('reached' in agents[0], false);
});

test('review 8: a pickup that landed does not override a watch nobody could run: the stop is kept', async () => {
  const UNWATCHED = { at: 'unsure', unwatched: true };
  const landed = say(UNWATCHED, { asked: true, saved: true, pickup: true });
  assert.match(landed, /Kosmos could not watch it reach its prompt, so look at it before you send it anything\./);
  assert.doesNotMatch(landed, /picks up from its handoff once its new session is up/);
  // CONTROL: a watch that RAN and ran out of time is overridden by a landed pickup, as before.
  assert.doesNotMatch(say(UNSURE, { asked: true, saved: true, pickup: true }), /did not see it reach|could not watch/);
  // Through the move: the pane could not be read before the restart, and the pickup then reports it landed.
  const d = deps({
    handoff: () => ({ ask: async (n) => ({ asked: true, path: '/h/' + n + '.md', before: {} }), isFresh: () => true,
      pickup: async () => ({ ok: true }), waitMs: 2000, pollMs: 5 }),
    settle: () => ({ before: async () => { throw new Error('its pane could not be read'); }, after: async () => ({ at: 'prompt' }) }),
  });
  const { out } = await moved(d);
  await until(() => /is pointed at it\.$/.test(accountmove.read(out.body.id).agents[0].because));
  const a = accountmove.read(out.body.id).agents[0];
  assert.equal(a.reached, 'unsure', 'a landed pickup called an unwatched session seen at its prompt');
  assert.match(a.because, /Kosmos could not watch it reach its prompt/);
});

test('review 8: an unsure that names no seconds (the watch\'s own fault path) never names a wait', async () => {
  const d = deps({ settle: () => ({ before: () => ({ target: 't' }), after: async () => ({ at: 'unsure' }) }) });
  const { agents } = await moved(d);
  assert.equal(agents[0].reached, 'unsure');
  assert.match(agents[0].because, /Kosmos could not watch it reach its prompt/);
  assert.doesNotMatch(agents[0].because, /seconds/);
  // CONTROL: one that ran its budget names it.
  accountmove.resetForTests();
  const d2 = deps({ settle: () => ({ before: () => ({ target: 't' }), after: async () => UNSURE }) });
  assert.match((await moved(d2)).agents[0].because, /within 25 seconds/);
});
