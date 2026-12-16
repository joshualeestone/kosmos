'use strict';
require('./test-support/tmpscope');

/**
 * kosmos#9810 piece 2: `kosmos reply --status` (GET /api/inbox?status=1), whether the agent's last answer reached its
 * person. The card's check: an answer written in the session and never sent reads "Not sent"; after a real reply
 * (keepAgentReply, what `kosmos reply` stores) the same command reads "Sent", with whether the person opened the
 * conversation after it.
 *
 *   node --test server.reply-status-9810.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-9810-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const { start, server, boardAuthState, keepAgentReply } = require('./server');
const fleet = require('./test-support/fleet');
const chat = require('./engine/chat');
const sendertoken = require('./engine/sendertoken');
const { assertSandboxedDataRoot } = require('./test-support/data-root-sandbox');
assertSandboxedDataRoot(SANDBOX, [require('./engine/store').ROOT, chat.threadFile(chat.DIRECT, 'kim')]);

let base;
/* kosmos#11233: every status text now ends with the when-they-usually-write paragraph, on its own line. */
const ACTIVE_LINE = '\\n(?:Kosmos cannot tell (?:yet|right now) when your person is usually around[^\\n]*|Your person [^\\n]*)\\n$';
const placed = { state: chat.DELIVERY.PLACED };
const T = Date.parse('2026-12-01T10:00:00Z');
const at = (min) => new Date(T + min * 60000).toISOString();

test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  boardAuthState.token = 'BOARDTOKEN_9810_0123456789abcdef';
  boardAuthState.on = false;
});
test.after(() => { try { server.close(); } catch { /* best effort */ } });

async function status(who, asText = true) {
  const board = fleet.install([fleet.agent(who, { state: 'idle' })]);
  const tok = sendertoken.mint(who).token;
  try {
    const res = await fetch(base + '/api/inbox?status=1' + (asText ? '&as=text' : ''), { headers: { 'x-kosmos-agent-token': tok } });
    const text = await res.text();
    let json = {}; try { json = JSON.parse(text); } catch { /* text arm */ }
    return { code: res.status, text, json };
  } finally { sendertoken.revoke(who); board.restore(); }
}

test('the card\'s check: an answer never sent reads Not sent with the message\'s time; a real reply then reads Sent', async () => {
  chat.appendMessage(chat.DIRECT, 'kim', { text: 'first', at: at(0), delivery: placed });
  keepAgentReply('kim', 'answer one', at(5));
  chat.appendMessage(chat.DIRECT, 'kim', { text: 'where is the plan?', at: at(60), delivery: placed });
  const before = await status('kim');
  assert.equal(before.code, 200, before.text);
  assert.match(before.text, new RegExp('^Not sent: the person\'s message of ' + at(60) + ' \\(\\d+ days ago\\) has no reply from you after it\\. Your last reply was ' + at(5)));
  assert.match(before.text, /run kosmos reply "<your answer>"/);
  const j = await status('kim', false);
  assert.equal(j.json.state, 'not_sent');
  assert.equal(j.json.lastHeardAt, at(60));
  keepAgentReply('kim', 'here it is', at(70));
  const after = await status('kim');
  assert.match(after.text, new RegExp('^Sent: your last reply reached their conversation at ' + at(70)));
  assert.match(after.text, /They have not opened the conversation since/);
  assert.equal((await status('kim', false)).json.state, 'sent');
});

test('an open of the conversation after the reply is said; one before it is not', async () => {
  chat.appendMessage(chat.DIRECT, 'ana', { text: 'q', at: at(0), delivery: placed });
  keepAgentReply('ana', 'a', at(10));
  chat.markDmSeen('ana', T + 5 * 60000);
  assert.match((await status('ana')).text, /They have not opened the conversation since/, 'CONTROL: opened before the reply');
  chat.markDmSeen('ana', T + 20 * 60000);
  const r = await status('ana');
  assert.match(r.text, new RegExp('They opened the conversation after it, at ' + at(20)));
  assert.equal((await status('ana', false)).json.opened, true);
});

test('never answered, and nothing at all', async () => {
  chat.appendMessage(chat.DIRECT, 'bo', { text: 'hello?', at: at(0), delivery: placed });
  assert.match((await status('bo')).text, /^Not sent: .* You have not replied to them yet\./);
  // kosmos#11233: the when-they-usually-write paragraph follows on its own line.
  assert.match((await status('cy')).text, /^You have not replied to the person yet, and no message of theirs has reached you\.\n(?:Kosmos cannot tell (?:yet|right now) when your person is usually around[^\n]*|Your person [^\n]*)\n$/);
  chat.appendMessage(chat.DIRECT, 'gi', { text: 'never placed', at: at(0), delivery: { state: chat.DELIVERY.COULD_NOT } });
  assert.match((await status('gi')).text, /^You have not replied to the person yet, and no message of theirs has reached you\./, 'they wrote, it never reached the pane');
});

test('a person message that never reached the pane, or a menu answer, is not owed (as the page reads it)', async () => {
  chat.appendMessage(chat.DIRECT, 'di', { text: 'q', at: at(0), delivery: placed });
  keepAgentReply('di', 'a', at(10));
  chat.appendMessage(chat.DIRECT, 'di', { text: 'lost', at: at(20), delivery: { state: chat.DELIVERY.COULD_NOT } });
  chat.appendMessage(chat.DIRECT, 'di', { text: '1', wire: '1', at: at(30), delivery: placed });
  assert.match((await status('di')).text, /^Sent: /);
});

test('an unreadable record of when they opened it is said as unknown, never as not opened', async () => {
  chat.appendMessage(chat.DIRECT, 'el', { text: 'q', at: at(0), delivery: placed });
  keepAgentReply('el', 'a', at(10));
  const saved = fs.existsSync(chat.DM_SEEN) ? fs.readFileSync(chat.DM_SEEN) : null;
  fs.mkdirSync(path.dirname(chat.DM_SEEN), { recursive: true });
  fs.writeFileSync(chat.DM_SEEN, 'not json');
  try {
    const r = await status('el');
    assert.match(r.text, /Kosmos cannot tell right now whether they opened the conversation since\./);
    assert.doesNotMatch(r.text, /have not opened/);
    assert.equal((await status('el', false)).json.opened, null);
  } finally { if (saved) fs.writeFileSync(chat.DM_SEEN, saved); else fs.rmSync(chat.DM_SEEN, { force: true }); }
  assert.match((await status('el')).text, /They have not opened the conversation since/, 'CONTROL: readable again');
});

test('a line Kosmos sent automatically for the person is not "Not sent" (the reminder\'s rule, one rule)', async () => {
  chat.appendMessage(chat.DIRECT, 'fa', { text: 'q', at: at(0), delivery: placed });
  keepAgentReply('fa', 'a', at(10));
  chat.appendMessage(chat.DIRECT, 'fa', { text: 'hello', at: at(20), automatic: true, delivery: placed });
  assert.match((await status('fa')).text, /^Sent: /, 'a restart\'s hello is not the person\'s message');
  chat.appendMessage(chat.DIRECT, 'fa', { text: 'real', at: at(30), delivery: placed });
  assert.match((await status('fa')).text, /^Not sent: the person's message of /, 'CONTROL: their own message is');
});

test('round 3: "after their last message" only when there is one', async () => {
  keepAgentReply('ho', 'hello, I am set up', at(0));
  const r = await status('ho');
  assert.match(r.text, /^Sent: your last reply reached their conversation at \S+ \([^)]*\)\. /);
  assert.doesNotMatch(r.text, /after their last message/);
});

test('round 5: while paused, Kosmos\'s own notice in the agent\'s name is not "your reply"', async () => {
  const store = require('./engine/store');
  chat.appendMessage(chat.DIRECT, 'iv', { text: 'q', at: at(0), delivery: placed });
  keepAgentReply('iv', 'a', at(10));
  chat.appendMessage(chat.DIRECT, 'iv', { text: 'where is it?', at: at(20), delivery: placed });
  keepAgentReply('iv', 'Kosmos: your daily limit is reached', at(30), { kosmos: true });
  store.writeProfile('iv', { kind: 'swarm', swarm: { active: false, pausedAt: at(25) } });
  assert.equal(require('./engine/swarm').pauseOf(store.readProfile('iv')).paused, true, 'fixture: paused');
  assert.equal(chat.dmOwes(chat.readThread(chat.DIRECT, 'iv').messages, 'iv', { paused: true, pausedSince: at(25) }).state, 'clear', 'CONTROL: dmOwes alone counts the standing notice as sent');
  assert.match((await status('iv')).text, /^Not sent: the person's message of /);
});

/* kosmos#11036: a reply that carried answer buttons (`kosmos reply --option`) says whether the person answered them,
   and with which. A tap is sent as the person's own message in the button's words. */
test('#11036: answer buttons read not answered, then the one tapped and when; a reply with no buttons reads as before', async () => {
  // CONTROL: no reply ever carried buttons, so the text and the JSON are exactly the 9810 ones.
  chat.appendMessage(chat.DIRECT, 'jo', { text: 'q', at: at(0), delivery: placed });
  keepAgentReply('jo', 'a', at(10));
  const plain = await status('jo');
  assert.match(plain.text, /^Sent: your last reply reached their conversation at \S+ \([^)]*\), after their last message that reached you\. They have not opened the conversation since, as far as Kosmos can tell\.\n(?:Kosmos cannot tell (?:yet|right now) when your person is usually around[^\n]*|Your person [^\n]*)\n$/);
  assert.equal('answer' in (await status('jo', false)).json, false);

  chat.appendMessage(chat.DIRECT, 'ka', { text: 'ship it?', at: at(0), delivery: placed });
  keepAgentReply('ka', 'Ready. Shall I ship it?', at(10), { options: ['Yes, ship it', 'Not yet'] });
  const waiting = await status('ka');
  assert.match(waiting.text, new RegExp('Your reply of ' + at(10) + ' \\([^)]*\\) offered answer buttons \\("Yes, ship it", "Not yet"\\): they have not answered yet\\.' + ACTIVE_LINE));
  const wj = (await status('ka', false)).json;
  assert.deepEqual(wj.answer, { askedAt: at(10), offered: ['Yes, ship it', 'Not yet'], state: 'waiting', chose: null, answeredAt: null, reached: null });

  chat.appendMessage(chat.DIRECT, 'ka', { text: 'Not yet', at: at(20), delivery: placed });
  const chose = await status('ka');
  assert.match(chose.text, /^Not sent: /, 'the tap is the person\'s message, owed a reply as any other');
  assert.match(chose.text, new RegExp('they chose "Not yet" at ' + at(20) + ' \\([^)]*\\)\\.' + ACTIVE_LINE));
  assert.deepEqual((await status('ka', false)).json.answer, { askedAt: at(10), offered: ['Yes, ship it', 'Not yet'], state: 'chose', chose: 'Not yet', answeredAt: at(20), reached: true });
  // A later message of theirs does not change which they chose: the first one after the reply is the answer.
  chat.appendMessage(chat.DIRECT, 'ka', { text: 'Yes, ship it', at: at(30), delivery: placed });
  assert.equal((await status('ka', false)).json.answer.chose, 'Not yet');
});

test('#11036: their own words instead of a button; Kosmos\'s own lines and an older reply\'s buttons are not the answer', async () => {
  chat.appendMessage(chat.DIRECT, 'lu', { text: 'q', at: at(0), delivery: placed });
  keepAgentReply('lu', 'old ask', at(5), { options: ['Old A', 'Old B'] });
  chat.appendMessage(chat.DIRECT, 'lu', { text: 'Old A', at: at(6), delivery: placed });
  keepAgentReply('lu', 'new ask', at(10), { options: ['Red', 'Blue'] });
  chat.appendMessage(chat.DIRECT, 'lu', { text: 'Red', at: at(15), automatic: true, delivery: placed });
  chat.appendMessage(chat.DIRECT, 'lu', { text: 'Red', at: at(16), kosmos: true, delivery: placed });   // appendMessage keeps kosmos, not kind
  assert.equal((await status('lu', false)).json.answer.state, 'waiting', 'a line Kosmos sent for them is not their answer');
  assert.deepEqual((await status('lu', false)).json.answer.offered, ['Red', 'Blue'], 'the newest reply with buttons is the one read');
  chat.appendMessage(chat.DIRECT, 'lu', { text: 'green, please', at: at(20), delivery: placed });
  const r = await status('lu');
  assert.match(r.text, new RegExp('they answered in their own words at ' + at(20) + ' \\([^)]*\\), not with a button\\. To read it: kosmos inbox\\.' + ACTIVE_LINE));
  assert.doesNotMatch(r.text, /green, please/, 'their words are not printed here');
  const j = (await status('lu', false)).json.answer;
  assert.equal(j.state, 'own_words'); assert.equal(j.chose, null); assert.equal(j.answeredAt, at(20));
});

test('#11036 review 1: a digit button that answered a menu in the pane, a tap that has not reached the session, the same millisecond', async () => {
  // A tap of "1" while a question menu was open is kept with the menu item's words and the tap in `wire`.
  chat.appendMessage(chat.DIRECT, 'mo', { text: 'q', at: at(0), delivery: placed });
  keepAgentReply('mo', 'Which? 1 or 2', at(10), { options: ['1', '2'] });
  chat.appendMessage(chat.DIRECT, 'mo', { text: 'Yes, allow once', wire: '1', at: at(20), delivery: placed });
  const mj = (await status('mo', false)).json.answer;
  assert.equal(mj.state, 'chose'); assert.equal(mj.chose, '1');

  chat.appendMessage(chat.DIRECT, 'nu', { text: 'q', at: at(0), delivery: placed });
  keepAgentReply('nu', 'Ship it?', at(10), { options: ['Yes', 'No'] });
  chat.appendMessage(chat.DIRECT, 'nu', { text: 'Yes', at: at(20), delivery: { state: chat.DELIVERY.COULD_NOT } });
  const n = await status('nu');
  assert.match(n.text, /they chose "Yes" at \S+ \([^)]*\)\. That answer did not reach your session\.\n(?:Kosmos cannot tell (?:yet|right now) when your person is usually around[^\n]*|Your person [^\n]*)\n$/);
  assert.equal((await status('nu', false)).json.answer.reached, false);
  chat.appendMessage(chat.DIRECT, 'pi', { text: 'q', at: at(0), delivery: placed });
  keepAgentReply('pi', 'Ship it?', at(10), { options: ['Yes', 'No'] });
  chat.appendMessage(chat.DIRECT, 'pi', { text: 'Yes', at: at(20), delivery: { state: chat.DELIVERY.UNCONFIRMED } });
  assert.match((await status('pi')).text, /Kosmos cannot tell whether that answer reached your session\.\n(?:Kosmos cannot tell (?:yet|right now) when your person is usually around[^\n]*|Your person [^\n]*)\n$/, 'review 2: unconfirmed is not "did not"');
  assert.equal((await status('pi', false)).json.answer.reached, null);
  chat.appendMessage(chat.DIRECT, 'qu', { text: 'q', at: at(0), delivery: placed });
  keepAgentReply('qu', 'Ship it?', at(10), { options: ['Yes', 'No'] });
  chat.appendMessage(chat.DIRECT, 'qu', { text: 'Yes', at: at(20), delivery: placed });
  assert.doesNotMatch((await status('qu')).text, /reach your session|reached your session/, 'CONTROL: a tap that reached it');
  assert.equal((await status('qu', false)).json.answer.reached, true);
  // Review 2: Kosmos's own notice in the agent's name carrying buttons is never the ask.
  chat.appendMessage(chat.DIRECT, 'ru', { text: 'q', at: at(0), delivery: placed });
  keepAgentReply('ru', 'Ship it?', at(10), { options: ['Yes', 'No'] });
  keepAgentReply('ru', 'Kosmos: limit reached', at(15), { kosmos: true, options: ['Later'] });
  assert.deepEqual((await status('ru', false)).json.answer.offered, ['Yes', 'No']);

  // Stored after the reply in the same millisecond: after it, as the page reads it.
  chat.appendMessage(chat.DIRECT, 'ot', { text: 'q', at: at(0), delivery: placed });
  keepAgentReply('ot', 'Ship it?', at(10), { options: ['Yes', 'No'] });
  chat.appendMessage(chat.DIRECT, 'ot', { text: 'No', at: at(10), delivery: placed });
  assert.equal((await status('ot', false)).json.answer.chose, 'No');
});
