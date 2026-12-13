'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11009: GET /api/asks (`kosmos asks`) lists the caller's own open questions to its person, oldest first, each
 * with how long it has waited: its standing needs_you report, the open tasks it holds on hold for the person, and the
 * direct messages it sent after the person last wrote. Only the caller's own: another agent's report, holds and messages
 * never appear, and without the caller's own agent token the tasks are said not to have been looked at.
 *
 *   node --test server.asks-11009.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-11009asks-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const { start, server, boardAuthState } = require('./server');
const fleet = require('./test-support/fleet');
const sendertoken = require('./engine/sendertoken');
const selfreport = require('./engine/selfreport');
const projects = require('./engine/projects');
const tasks = require('./engine/tasks');
const chat = require('./engine/chat');
const { assertSandboxedDataRoot } = require('./test-support/data-root-sandbox');
assertSandboxedDataRoot(SANDBOX, [require('./engine/store').ROOT, selfreport.fileFor('leo'), chat.threadFile(chat.DIRECT, 'leo')]);

let base;
test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  boardAuthState.on = false;
});
test.after(() => { try { server.close(); } catch { /* best effort */ } });

const H = 3600 * 1000;
function withBoard(fn2) {
  const board = fleet.install([fleet.agent('leo', { state: 'idle' }), fleet.agent('mara', { state: 'idle' })]);
  return Promise.resolve().then(() => fn2()).finally(() => board.restore());
}
const tokenFor = (name) => { const m = sendertoken.mint(name); assert.ok(m.ok, m.because); return m.token; };
const get = (q, tok) => fetch(base + '/api/asks' + q, tok ? { headers: { 'x-kosmos-agent-token': tok } } : undefined);
function reports(name, rows) {
  const file = selfreport.fileFor(name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, rows.map((r) => JSON.stringify({ v: 1, ...r, at: new Date(r.at).toISOString() })).join('\n') + '\n');
}

test('#11009 kosmos asks lists the caller\'s own question, held tasks and unanswered messages, oldest first, and only its own', async () => {
  await withBoard(async () => {
    const now = Date.now();
    const site = projects.create({ name: 'Site' }).id;
    projects.mutate(site, (p) => ({ ...p, agents: ['leo', 'mara'] }));
    const held = tasks.create(site, { sentence: 'Pick the domain', who: 'leo' }).number;
    tasks.setOnHold(site, held, true, { forPerson: true, because: 'which domain to buy' });
    const plainHold = tasks.create(site, { sentence: 'Wait on the vendor', who: 'leo' }).number;
    tasks.setOnHold(site, plainHold, true, {});                                  // held, but not for the person
    const marasHold = tasks.create(site, { sentence: 'MARA-ONLY question', who: 'mara' }).number;
    tasks.setOnHold(site, marasHold, true, { forPerson: true });                // another agent's
    const closedHold = tasks.create(site, { sentence: 'Closed one', who: 'leo' }).number;
    tasks.setOnHold(site, closedHold, true, { forPerson: true });
    tasks.close(site, closedHold);

    reports('leo', [{ state: 'working', by: 'auto', at: now - 30 * H }, { state: 'needs_you', by: 'agent', because: 'May I merge the header?', at: now - 26 * H },
      { state: 'needs_you', by: 'agent', because: 'May I merge the header?', at: now - 2 * H }]);
    reports('mara', [{ state: 'needs_you', by: 'agent', because: 'MARA-ONLY report', at: now - 50 * H }]);
    chat.appendMessage(chat.DIRECT, 'leo', { text: 'hello', at: new Date(now - 48 * H).toISOString(), delivery: { state: chat.DELIVERY.PLACED } });
    chat.appendMessage(chat.DIRECT, 'leo', { from: 'leo', text: 'which colour?', at: new Date(now - 5 * H).toISOString(), delivery: { state: chat.DELIVERY.PLACED } });
    chat.appendMessage(chat.DIRECT, 'leo', { from: 'leo', text: 'and the font?', at: new Date(now - 4 * H).toISOString(), delivery: { state: chat.DELIVERY.PLACED } });

    const tok = tokenFor('leo');
    const stamp = (f) => projects.mutate(site, (p) => ({ ...p, tasks: p.tasks.map((t) => (t.number === held ? { ...t, ...f } : t)) }));
    const kinds = async () => (await (await get('', tok)).json()).items;

    // Not told yet: listed apart, not counted as waiting, with no waiting age (the wait on them has not begun as far as
    // Kosmos can see), only how long it has been marked.
    const json = await (await get('', tok)).json();
    assert.equal(json.ok, true, JSON.stringify(json));
    assert.deepEqual([json.tasksRead, json.tasks], [true, 'read']);
    assert.deepEqual(json.items.map((x) => x.kind), ['question', 'messages', 'unasked'], 'not oldest first: ' + JSON.stringify(json.items));
    assert.equal(json.items[0].at, new Date(now - 26 * H).toISOString(), 'asking again reset the question\'s age');
    assert.equal(json.items[1].count, 2);
    assert.deepEqual([json.items[2].number, json.items[2].at], [held, null]);
    const untold = await (await get('?as=text', tok)).text();
    assert.match(untold, /^Waiting on your person, oldest first \(2\):\n/, untold);
    assert.match(untold, new RegExp('Kosmos has not seen you ask them[^\\n]*\\n- marked up to \\d+ minutes? ago: task ' + held + ' of ' + site + ', on hold for them: "Pick the domain", because "which domain to buy"'), untold);

    // Told (holdtold's onHoldToldAt, the age of the ask): dated from the first tell, so it sorts first here.
    stamp({ onHoldToldAt: new Date(now - 30 * H).toISOString(), onHoldLastToldAt: new Date(now - 30 * H).toISOString() });
    const told = await kinds();
    assert.deepEqual(told.map((x) => x.kind), ['hold', 'question', 'messages'], JSON.stringify(told));
    assert.equal(told[0].at, new Date(now - 30 * H).toISOString());

    // A new reason is a new question (setOnHold drops the told marks): not asked yet again, never the old age.
    tasks.setOnHold(site, held, true, { because: 'which domain, now with prices' });
    const rewritten = (await kinds()).find((x) => x.number === held);
    assert.deepEqual([rewritten && rewritten.kind, rewritten && rewritten.at], ['unasked', null], 'a rewritten question kept the old ask\'s age: ' + JSON.stringify(rewritten));

    // Answered after the latest ask: not waiting on them; said apart, with what to do.
    stamp({ onHoldToldAt: new Date(now - 30 * H).toISOString(), onHoldLastToldAt: new Date(now - 30 * H).toISOString(), onHoldAnsweredAt: new Date(now - 3 * H).toISOString() });
    const answered = await (await get('?as=text', tok)).text();
    assert.match(answered, /^Waiting on your person, oldest first \(2\):\n/, answered);
    assert.match(answered, new RegExp('They answered these after you last asked[^\\n]*\\n- answered 3 hours ago: task ' + held + ' of ' + site), answered);
    // The control: asking again after their answer makes it wait on them again, dated from that ask (review: not from
    // the first tell, which would count the round they already answered).
    stamp({ onHoldLastToldAt: new Date(now - 60000).toISOString() });
    const again = (await kinds()).find((x) => x.number === held);
    assert.deepEqual([again.kind, again.at], ['hold', new Date(now - 60000).toISOString()], JSON.stringify(again));

    const text = await (await get('?as=text', tok)).text();
    assert.match(text, /^Waiting on your person, oldest first \(3\):\n/);
    assert.match(text, /- waiting 26 hours: your needs_you report, "May I merge the header\?"/);
    assert.match(text, /- waiting 5 hours: 2 direct messages you sent them since they last wrote/);
    assert.match(text, new RegExp('- waiting at least 1 minute: task ' + held + ' of ' + site + ', on hold for them: "Pick the domain", because "which domain, now with prices"'));
    assert.doesNotMatch(text, /MARA-ONLY|Wait on the vendor|Closed one/, 'another agent\'s or a non-person hold was listed: ' + text);

    // A restart (an automatic started) ends the question, as on the board; the messages and the hold still wait.
    reports('leo', [{ state: 'needs_you', by: 'agent', because: 'May I merge the header?', at: now - 26 * H }, { state: 'started', by: 'auto', at: now - 60000 }]);
    const restarted = await (await get('?as=text', tok)).text();
    assert.doesNotMatch(restarted, /needs_you report/, 'a restart did not end the question: ' + restarted);
    assert.match(restarted, /^Waiting on your person, oldest first \(2\):/, restarted);

    // The control: the person answers and the agent reports again, so nothing is waiting.
    chat.appendMessage(chat.DIRECT, 'leo', { text: 'blue, and the usual font', at: new Date(now - 60000).toISOString(), delivery: { state: chat.DELIVERY.PLACED } });
    reports('leo', [{ state: 'needs_you', by: 'agent', because: 'May I merge the header?', at: now - 26 * H }, { state: 'working', by: 'agent', because: 'merging', at: now - 30000 }]);
    tasks.setOnHold(site, held, false, {});
    const none = await (await get('?as=text', tok)).text();
    assert.match(none, /^Nothing of yours is waiting on your person/, none);

    // mara with her own token sees her own, never leo's, even naming a pane that maps to leo (the token wins).
    const messagesEngine = require('./engine/messages');
    messagesEngine.setRunner(() => ({ ok: true, session: 'leo-discord' }));
    let maras;
    try { maras = await (await get('?as=text&from_pane=%251', tokenFor('mara'))).text(); } finally { messagesEngine.resetForTests(); }
    assert.match(maras, /MARA-ONLY report/);
    assert.match(maras, /MARA-ONLY question/);
    assert.doesNotMatch(maras, /merge the header|Pick the domain/);
    // A conversation that cannot be read is said, never read as answered (the control is the line above: read, nothing).
    const thread = chat.threadFile(chat.DIRECT, 'leo');
    fs.writeFileSync(thread, '{not json\n');
    const unread = await (await get('?as=text', tok)).text();
    assert.match(unread, /conversation with them could not be read/, unread);
    assert.doesNotMatch(unread, /Nothing of yours|no direct message of yours is waiting/, unread);
    fs.rmSync(thread, { force: true });

    // Reports are read by the fleet fixture too: leave none behind for the next test.
    for (const n of ['leo', 'mara']) fs.rmSync(selfreport.fileFor(n), { force: true });
  });
});

test('#11009 without the caller\'s own agent token the tasks are said not to have been looked at, never reported as none', async () => {
  await withBoard(async () => {
    // fake-tmux answers one session for every pane, so the pane is mapped to leo (as server.away-openwork-9239's pane arm).
    const messagesEngine = require('./engine/messages');
    messagesEngine.setRunner(() => ({ ok: true, session: 'leo-discord' }));
    let pane;
    try { pane = await (await get('?as=text&from_pane=%251')).text(); } finally { messagesEngine.resetForTests(); }
    assert.doesNotMatch(pane, /could not match|not something we can/, 'premise: the pane did not resolve to an agent: ' + pane);
    assert.match(pane, /listed only when you run this with your own agent token/, pane);
    assert.doesNotMatch(pane, /Nothing of yours|no open task of yours/, 'tasks never looked at read as none: ' + pane);
  });
});

/* An enforcing board: GET /api/asks is in LOOPBACK_AGENT_ROUTES, so the agent's own token alone is admitted, and a bare
   pane with no credential is refused (denyPaneFallback). The token arm is the control that the refusal is about the
   credential, not the route. */
test('#11009 AUTH: an enforcing board refuses a bare pane and admits the agent\'s own token', async () => {
  await withBoard(async () => {
    const tok = tokenFor('leo');
    boardAuthState.on = true;
    boardAuthState.token = 'BOARDTOKEN_asks_0123456789abcdef';
    try {
      const messagesEngine = require('./engine/messages');
      messagesEngine.setRunner(() => ({ ok: true, session: 'leo-discord' }));
      let bare;
      try { bare = await get('?as=text&from_pane=%251'); } finally { messagesEngine.resetForTests(); }
      assert.equal(bare.status, 403, 'a bare pane was answered on an enforcing board: ' + await bare.text());
      const own = await get('?as=text', tok);
      const text = await own.text();
      assert.equal(own.status, 200, 'the agent\'s own token was refused on an enforcing board: ' + text);
      assert.match(text, /Nothing of yours is waiting on your person|Waiting on your person/, text);
    } finally {
      boardAuthState.on = false;
      boardAuthState.token = null;
    }
  });
});
