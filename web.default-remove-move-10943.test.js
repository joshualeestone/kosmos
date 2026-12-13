'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10943 slice 2 on the page, by RUNNING the real Disconnect/Remove row handler (lifted out of web/index.html by
   brace matching, as web.disconnect-stop-2570.test.js finds it) against a fake row, fetch and move.
   Josh's case: the default Claude row holds the previous person's sign-in and the new person's agents run on it, so
   Remove is refused. The default row must offer to MOVE those agents to another signed-in Claude account and then
   remove, never to stop them; with no account to take them it must say to sign one in first.
     node --test web.default-remove-move-10943.test.js */
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
/* LAST is the board's REAL cards (fixture-discipline): sandbox the roots before requiring the fleet. */
const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'defremove-move-10943-'));
process.env.AGENT_WORKFORCE_DATA = nodePath.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = nodePath.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = nodePath.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = nodePath.join(SANDBOX, 'launch');
const test = require('node:test');
const assert = require('node:assert/strict');
const fleet = require('./test-support/fleet');
const BOARD = fleet.install([fleet.agent('Ada', { ours: false }), fleet.agent('Guide', { ours: false })]);
test.after(() => { try { BOARD.restore(); } catch { /* best effort */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });
const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');

function loopSource() {
  const start = PAGE.indexOf("for (const btn of box.querySelectorAll('[data-forget], [data-remove]'))");
  assert.ok(start >= 0, 'the account-row loop moved or was renamed');
  const open = PAGE.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < PAGE.length; i++) {
    if (PAGE[i] === '{') depth++;
    else if (PAGE[i] === '}') { depth--; if (depth === 0) return PAGE.slice(start, i + 1); }
  }
  throw new Error('unbalanced loop');
}

const DEF = '/h/.claude';
const HERS = { dir: '/h/.claude-hers', provider: 'anthropic', isDefault: false, email: 'hers@example.com', bulkTargetable: true, connection: { state: 'connected' } };
const MINE = { dir: DEF, provider: 'anthropic', isDefault: true, email: 'old@example.com' };

function rig({ list, responses, moveSays = 'Moved Ada and Guide to hers@example.com.', row = 'default', allMoved = true }) {
  const listeners = {};
  const btn = {
    dataset: row === 'default' ? { forget: DEF, forgetProvider: 'claude', confirm: 'Remove it?' } : { forget: HERS.dir, forgetProvider: 'claude' },
    textContent: row === 'default' ? 'Remove' : 'Disconnect', disabled: false,
    attrs: { 'aria-label': row === 'default' ? 'Remove old@example.com (Claude)' : 'Disconnect hers@example.com (Claude)' },
    classList: { add() {}, remove() {}, contains() { return false; } },
    getAttribute(k) { return this.attrs[k]; }, setAttribute(k, v) { this.attrs[k] = v; },
    addEventListener(t, f) { listeners[t] = f; }, focus() {},
  };
  const box = { querySelectorAll: () => [btn] };
  const msg = { textContent: '', scrollIntoView() {} };
  const sent = [];
  const moves = [];
  let paints = 0;
  const fetch = async (url, opts) => {
    sent.push({ url, body: opts && opts.body ? JSON.parse(opts.body) : null });
    const r = responses.shift();
    assert.ok(r, 'an unexpected request: ' + url);
    return { ok: r.status === 200, status: r.status, json: async () => r.body };
  };
  const deps = {
    box, msg, list, fetch,
    LAST: BOARD.agents,
    acctCancelSay() {}, paintAccounts: async () => { paints += 1; },
    moveAccountAgents: async (from, to, names, onProgress, stopped, report) => {
      moves.push({ from, to, names, stopped });
      if (onProgress) onProgress(names.length, names.length);
      if (report) report.allMoved = allMoved;
      return moveSays;
    },
    acctBulkTarget: (x, fromDir) => !!x && !!x.dir && x.dir !== fromDir && x.bulkTargetable === true,
    acctPrimaryName: (a) => a.email,
    acctModelRisks: () => ({ models: [], unknown: [], unknownIds: [], top: null }),
    acctModelWarn: () => '',
    cardStOf: () => ({ pres: 'on' }),
    document: { getElementById: () => null },
  };
  const names = Object.keys(deps);
  // eslint-disable-next-line no-new-func
  new Function(...names, loopSource())(...names.map((k) => deps[k]));
  const press = async () => { await listeners.click(); };
  return { btn, msg, sent, moves, press, paints: () => paints };
}

const REFUSED = { status: 400, body: { error: '2 agents are set up to run on this account: Ada, Guide. Move them to another account or remove them first.', usedBy: ['Ada', 'Guide'] } };
const REMOVED = { status: 200, body: { forgotten: true, because: 'That account is removed.' } };

test('kosmos#10943: the default row offers move-then-remove, and the next press moves every agent, then removes', async () => {
  const r = rig({ list: [MINE, HERS], responses: [REFUSED, REMOVED] });
  await r.press();                                  // arms "Remove it?"
  assert.equal(r.btn.textContent, 'Remove it?');
  assert.equal(r.sent.length, 0, 'the first press only arms');
  await r.press();                                  // sends Remove; refused, names the agents
  assert.equal(r.sent.length, 1);
  assert.deepEqual(r.sent[0].body, { dir: DEF }, 'a plain Remove: no stopAgents, no remove flag');
  assert.equal(r.btn.textContent, 'Move 2 agents to hers@example.com and remove?');
  assert.match(r.btn.attrs['aria-label'], /^Move 2 agents to hers@example\.com and remove\? /, 'the spoken name starts with the visible words');
  assert.match(r.msg.textContent, /Press again to move them to hers@example\.com, the same as Move does, and then remove this account\./);
  assert.equal(r.moves.length, 0, 'nothing moves before the person agrees');
  await r.press();                                  // moves, then Remove again
  assert.deepEqual(r.moves.map((m) => [m.from, m.to, m.names]), [[DEF, HERS.dir, ['Ada', 'Guide']]], 'every named agent, the Guide included, goes to her account');
  assert.equal(r.sent.length, 2);
  assert.deepEqual(r.sent[1].body, { dir: DEF }, 'the removal after the move is a plain Remove the server re-checks');
  assert.ok(!r.sent.some((s) => s.body && s.body.stopAgents), 'the default row never stops agents');
  assert.equal(r.paints(), 1);
  assert.equal(r.msg.textContent, 'Moved Ada and Guide to hers@example.com. That account is removed.');
});

test('kosmos#10943: a move that the server still sees an agent behind is not offered again, and nothing is removed', async () => {
  // The move reported every agent moved, but the server's re-check still names one (it was added meanwhile).
  const r = rig({ list: [MINE, HERS], responses: [REFUSED, { status: 400, body: { error: 'Guide is set up to run on this account.', usedBy: ['Guide'] } }],
    moveSays: 'Moved 2 agents.' });
  await r.press(); await r.press(); await r.press();
  assert.equal(r.moves.length, 1);
  assert.equal(r.btn.textContent, 'Remove', 'back at rest, not re-armed with a second move');
  assert.equal(r.msg.textContent, 'Moved 2 agents. Guide is set up to run on this account. So this account was not removed.');
  assert.equal(r.paints(), 0);
});

test('kosmos#10943 review 2.2: a move with an agent not yet on the new account sends NO removal', async () => {
  const r = rig({ list: [MINE, HERS], responses: [REFUSED], allMoved: false, moveSays: 'Moved 1 agent. Not restarted yet (Guide).' });
  await r.press(); await r.press(); await r.press();
  assert.equal(r.moves.length, 1);
  assert.equal(r.sent.length, 1, 'only the first refused Remove went out; nothing was removed after the move');
  assert.equal(r.btn.textContent, 'Remove');
  assert.equal(r.msg.textContent, 'Moved 1 agent. Not restarted yet (Guide). This account was not removed, because not every agent has finished moving. Press Remove again once they have.');
});

test('kosmos#10943 review 2.5: an account not checked live as connected is never the target', async () => {
  const r = rig({ list: [MINE, { ...HERS, connection: { state: 'rejected' } }], responses: [REFUSED] });
  await r.press(); await r.press();
  assert.equal(r.moves.length, 0);
  assert.match(r.msg.textContent, /Sign in another Claude account on this computer first/);
});

test('kosmos#10943: with no other account that can take them, it says to sign one in, and offers no stop', async () => {
  const r = rig({ list: [MINE, { ...HERS, bulkTargetable: false }], responses: [REFUSED] });
  await r.press(); await r.press();
  assert.equal(r.btn.textContent, 'Remove');
  assert.match(r.msg.textContent, /Sign in another Claude account on this computer first, so they have somewhere to go, then press Remove again\.$/);
  assert.equal(r.moves.length, 0);
  await r.press();
  assert.equal(r.btn.textContent, 'Remove it?', 'a later press starts over with the ordinary confirm, never a stop offer');
});

test('kosmos#10943 CONTROL: a non-default Claude row still gets the stop offer, unchanged', async () => {
  const r = rig({ row: 'other', list: [MINE, HERS], responses: [{ status: 400, body: { error: 'Ada is set up to run on this account.', usedBy: ['Ada'] } }] });
  await r.press(); await r.press();
  assert.equal(r.btn.textContent, 'Disconnect and stop Ada?', 'the ordinary stop offer, which this card leaves alone');
  assert.equal(r.moves.length, 0);
});

test('kosmos#10943 review 4: after a move, further presses never offer the move again on that button', async () => {
  const r = rig({ list: [MINE, HERS], responses: [REFUSED, REFUSED, REFUSED, REFUSED], moveSays: 'Moved 2 agents.' });
  await r.press(); await r.press(); await r.press();     // refused, armed with the move, moved then refused again
  assert.equal(r.moves.length, 1);
  await r.press(); await r.press();                      // a fresh try later: no second move is offered or run
  assert.equal(r.moves.length, 1, 'the move ran again');
  assert.doesNotMatch(r.btn.textContent, /^Move /);
  assert.match(r.msg.textContent, /So this account was not removed\./);
});
