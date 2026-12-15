'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11171: `kosmos post --corrects <id>`: an agent's later post replaces an earlier one of its own in that room,
 * through the real POST /api/post and both reads of the room. The later post names the earlier one, the earlier one says
 * which post stands now, and whoever the earlier one woke is woken again. Nobody can mark another's post.
 *
 * Sandbox and harness as server.post-pin-11035.test.js: the roots are temp folders set BEFORE server.js is required.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-11171-')));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const { start, server, boardAuthState } = require('./server');
const fleet = require('./test-support/fleet');
const chat = require('./engine/chat');
const messages = require('./engine/messages');
const projects = require('./engine/projects');
const roomhold = require('./engine/roomhold');
const sendertoken = require('./engine/sendertoken');

const TOK = 'BOARDTOKEN_11171_0123456789abcdef';
const ROOM = 'room-11171';
const OTHER = 'other-11171';
const TOKENS = {};
let base;

test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  boardAuthState.on = true;
  boardAuthState.token = TOK;
  for (const who of ['leo', 'mara', 'raph']) {
    const minted = sendertoken.mint(who);
    assert.ok(minted.ok, JSON.stringify(minted));
    TOKENS[who] = minted.token;
  }
  projects.readAll();
  projects.writeAll([
    { id: ROOM, name: 'Room', agents: ['leo', 'mara', 'raph'], createdAt: new Date().toISOString() },
    { id: OTHER, name: 'Other', agents: ['leo', 'mara'], createdAt: new Date().toISOString() },
  ]);
});
test.after(() => { try { server.close(); } catch { /* closed */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

function withRoom(fn) {
  const board = fleet.install(['leo', 'mara', 'raph'].map((n) => fleet.agent(n, { state: 'idle' })));
  messages.setRunner(() => ({ ok: true, session: 'leo-discord' }));
  // Every tmux call answers as a healthy pane, so a post is typed to whoever it wakes; nothing reaches a real tmux.
  chat.setRunner((args) => ({ ran: true, spawnFailed: false, status: 0, out: args[0] === 'display-message' ? '2.1.212\t\t0\n' : '', err: '' }));
  chat.setDryRun(false);
  return Promise.resolve().then(() => fn(board)).finally(() => { chat.setPauser(null); messages.setRunner(null); board.restore(); });
}
async function post(body, who = 'leo') {
  const res = await fetch(base + '/api/post', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': TOKENS[who] },
    body: JSON.stringify({ from_pane: '%3', new_post: true, project: ROOM, ...body }),
  });
  return (await res.json()).delivery;
}
const rowOf = (id) => (messages.record().rows || []).find((r) => r && r.kind === 'post' && r.id === id);
async function roomJson() {
  const res = await fetch(base + '/api/project/' + ROOM + '/room', { headers: { 'x-kosmos-board-token': TOK } });
  assert.equal(res.status, 200, await res.clone().text());
  return (await res.json()).rows.filter((m) => m.kind === 'post');
}
async function roomText(query, who) {
  const res = await fetch(base + '/api/project/' + ROOM + '/room?as=text' + (query || ''), {
    headers: { 'x-kosmos-board-token': TOK, ...(who ? { 'x-kosmos-agent-token': TOKENS[who] } : {}) } });
  return res.text();
}

test('#11171: a correction is marked on both posts, in both reads of the room', () => withRoom(async () => {
  const first = await post({ text: 'Leo -> Mara: the cut is at 3pm' });
  assert.ok(first.id, JSON.stringify(first));
  const plain = await post({ text: 'Leo -> Mara: the notes are in the folder' });
  const fix = await post({ text: 'the cut is at 4pm', corrects: first.id });
  assert.equal(fix.state, 'placed', JSON.stringify(fix));
  assert.equal(fix.corrects, first.id);
  assert.equal(rowOf(fix.id).corrects, first.id);
  assert.equal(rowOf(first.id).text, 'Leo -> Mara: the cut is at 3pm', 'the earlier words are not changed');

  const rows = await roomJson();
  const of = (id) => rows.find((m) => m.id === id);
  assert.equal(of(fix.id).corrects, first.id);
  assert.equal(of(first.id).replacedBy, fix.id);
  assert.equal('replacedBy' in of(fix.id), false);
  assert.equal('replacedBy' in of(plain.id), false, 'an ordinary post is unmarked');
  assert.equal('corrects' in of(plain.id), false);

  const text = await roomText();
  assert.match(text, new RegExp('\\[' + first.id + '\\] leo \\(replaced by \\[' + fix.id + '\\], read that one instead\\) -> mara: '), text);
  assert.match(text, new RegExp('\\[' + fix.id + '\\] leo \\(corrects \\[' + first.id + '\\]\\) -> mara: the cut is at 4pm'), text);
  assert.match(text, new RegExp('\\[' + plain.id + '\\] leo -> mara: '), text);
}));

test('#11171: whoever the earlier post woke is woken by the correction, and only they, with no name in the new words', () => withRoom(async () => {
  const first = await post({ text: 'Leo -> Mara: please check build 12' });
  assert.equal(first.outcomes.raph, 'quiet');
  const fix = await post({ text: 'build 13, not 12', corrects: first.id });
  assert.equal(fix.outcomes.mara, 'placed', JSON.stringify(fix.outcomes));
  assert.equal(fix.outcomes.raph, 'quiet');
  // Control: the same words as an ordinary post wake nobody.
  const alone = await post({ text: 'build 13, not 12, said plainly' });
  assert.equal(alone.outcomes.mara, 'quiet');
  // The row keeps its own @-names apart from who was carried over.
  assert.equal('mentioned' in rowOf(fix.id), false);
  assert.deepEqual(rowOf(fix.id).addressed, ['mara']);
}));

test('#11171: a replaced ask leaves the waiting list, and the post that replaced it stands there instead', () => withRoom(async () => {
  const first = await post({ text: 'Leo -> Raph: is the sky green?' });
  assert.match(await roomText('&unanswered=1', 'raph'), new RegExp('\\[' + first.id + '\\]'));   // control: it was listed
  const fix = await post({ text: 'is the sky blue?', corrects: first.id });
  const list = await roomText('&unanswered=1', 'raph');
  assert.match(list, new RegExp('\\[' + fix.id + '\\] leo'), list);
  assert.doesNotMatch(list, new RegExp('\\[' + first.id + '\\] leo'), list);
}));

test('#11171: refused, and nothing posted: another agent\'s post, another room\'s, none at all, a bad id, an answer beside it', () => withRoom(async () => {
  const mine = await post({ text: 'Leo -> Mara: one more thing' });
  const elsewhere = await post({ text: 'Leo -> Mara: over here', project: OTHER });
  const before = (messages.record().rows || []).filter((r) => r && r.kind === 'post').length;
  const sameWords = [];
  for (const [body, who] of [[{ corrects: mine.id }, 'mara'], [{ corrects: elsewhere.id }, 'leo'], [{ corrects: 'm99999' }, 'leo']]) {
    const d = await post({ text: 'changed', ...body }, who);
    assert.equal(d.state, 'could_not', JSON.stringify(d));
    sameWords.push(d.because.replace(/m\d+/, 'ID'));
  }
  assert.equal(new Set(sameWords).size, 1, 'the refusal tells no one that another\'s post exists: ' + sameWords.join(' | '));
  for (const body of [{ corrects: 'banana' }, { corrects: 12 }, { corrects: mine.id, in_reply_to: mine.id }]) {
    const d = await post({ text: 'changed', ...body });
    assert.equal(d.state, 'could_not', JSON.stringify(body) + ' ' + JSON.stringify(d));
  }
  assert.equal((messages.record().rows || []).filter((r) => r && r.kind === 'post').length, before);
  assert.equal((await post({ text: 'changed', corrects: mine.id })).state, 'placed');   // control: the same words go when it is theirs
}));

test('#11171: the same correction sent again is one post, and the same words without --corrects are another', () => withRoom(async () => {
  const first = await post({ text: 'Leo -> Mara: lunch at noon' });
  const a = await post({ text: 'lunch at one', corrects: first.id });
  const b = await post({ text: 'lunch at one', corrects: first.id });
  assert.equal(b.id, a.id);
  assert.equal(b.duplicate, true);
  assert.equal(b.corrects, first.id, 'a repeat still says what it corrects, or the CLI would blame an older board');
  const c = await post({ text: 'lunch at one' });
  assert.notEqual(c.id, a.id);
}));

test('#11171 review 1: correcting an answer tells the one it answered, and asks them nothing', () => withRoom(async () => {
  const typed = [];
  chat.setRunner((args, input) => {
    typed.push(JSON.stringify(args) + ' ' + (typeof input === 'string' ? input : JSON.stringify(input || '')));
    return { ran: true, spawnFailed: false, status: 0, out: args[0] === 'display-message' ? '2.1.212\t\t0\n' : '', err: '' };
  });
  const ask = await post({ text: 'Mara -> Leo: when is the cut?' }, 'mara');
  const answer = await post({ text: 'the cut is at 3pm', in_reply_to: ask.id });
  assert.equal(answer.outcomes.mara, 'placed', 'the precondition: an answer wakes its asker');
  typed.length = 0;
  const fix = await post({ text: 'the cut is at four', corrects: answer.id });
  assert.equal(fix.outcomes.mara, 'placed');
  assert.equal(fix.outcomes.raph, 'quiet');
  assert.equal('addressed' in rowOf(fix.id), false, 'telling is not asking');
  assert.doesNotMatch(await roomText('&unanswered=1', 'mara'), new RegExp('\\[' + fix.id + '\\] leo'));
  const envelope = typed.join('\n');
  assert.match(envelope, new RegExp(fix.id + '[^\\]]*corrects ' + answer.id + '[^\\]]*FYI, no reply requested'), envelope.slice(0, 1500));
  // Control: new words that name her do ask her.
  typed.length = 0;
  const asks = await post({ text: 'Leo -> Mara: four, does that work?', corrects: answer.id });
  assert.deepEqual(rowOf(asks.id).addressed, ['mara']);
  assert.match(typed.join('\n'), new RegExp('to answer, run: kosmos post --in-reply-to ' + asks.id));
}));

test('#11171 review 1: correcting an @all wakes the same members and stays a broadcast', () => withRoom(async () => {
  const all = await post({ text: '@all the board restarts at 5' });
  assert.equal('addressed' in rowOf(all.id), false, 'the precondition: an @all asks no one by name');
  const fix = await post({ text: 'the board restarts at 6', corrects: all.id });
  assert.deepEqual([fix.outcomes.mara, fix.outcomes.raph], ['placed', 'placed']);
  assert.equal('addressed' in rowOf(fix.id), false);
}));

test('#11171 review 1: a second correction of the first post still reaches and asks whoever the one between them asked', () => withRoom(async () => {
  const one = await post({ text: 'Leo -> Mara: please take the cover page' });
  const two = await post({ text: 'Leo -> Raph: please take the cover page, not her', corrects: one.id });
  assert.equal(two.outcomes.raph, 'placed');
  const three = await post({ text: 'nobody needs to take the cover page, it is done', corrects: one.id });
  assert.deepEqual([three.outcomes.mara, three.outcomes.raph], ['placed', 'placed']);
  assert.deepEqual([...rowOf(three.id).addressed].sort(), ['mara', 'raph']);
}));

test('#11171 review 1: new words for an answer to the person are still that answer', () => withRoom(async () => {
  const said = await fetch(base + '/api/project/' + ROOM + '/room', { method: 'POST',
    headers: { 'content-type': 'application/json', 'x-kosmos-board-token': TOK }, body: JSON.stringify({ text: 'when is the cut today?' }) });
  assert.equal(said.status, 200, await said.clone().text());
  const asked = (messages.record().rows || []).find((r) => r && r.kind === 'post' && r.operator === true && r.text === 'when is the cut today?');
  const answer = await post({ text: 'at 3pm', in_reply_to: asked.id });
  assert.equal(answer.repliesToPerson, true, JSON.stringify(answer));
  const fix = await post({ text: 'Leo -> Zed: at four', corrects: answer.id, hold_unreached: true });
  assert.equal(fix.state, 'placed', 'an answer to the person is never held: ' + JSON.stringify(fix));
  assert.equal(fix.repliesToPerson, true);
  // Control: a correction of a post that answered nobody is not the person's, and the same words are held.
  const plain = await post({ text: 'the notes are in' });
  assert.equal('repliesToPerson' in await post({ text: 'the notes are out', corrects: plain.id }), false);
  assert.equal((await post({ text: 'Leo -> Zed: at four', corrects: plain.id, hold_unreached: true })).held, true);
}));

test('#11171 review 2: a swarm switched off since is not woken by a correction, unless the new words name it', () => withRoom(async () => {
  const one = await post({ text: 'Leo -> Mara: please count the covers' });
  assert.equal(one.outcomes.mara, 'placed');
  const all = projects.readAll();
  const list = Array.isArray(all) ? all : all.projects;
  projects.writeAll(list.map((p) => (p.id === ROOM ? { ...p, swarmOff: ['mara'] } : p)));
  try {
    assert.equal(projects.swarmOffSet(ROOM).has('mara'), true, 'the precondition: she is off');
    const two = await post({ text: 'count the inside pages instead', corrects: one.id });
    assert.notEqual((two.outcomes || {}).mara, 'placed', JSON.stringify(two.outcomes));
    assert.equal('addressed' in rowOf(two.id), false);
    const three = await post({ text: 'Leo -> Mara: count the spines instead', corrects: one.id });
    assert.equal(three.outcomes.mara, 'placed', 'control: named in the new words');
    // Review 3: switched on again, an ask whose replacement never asked her is still on her list.
    const ask = await post({ text: 'Leo -> Mara: and weigh one box' });
    await post({ text: 'weigh two boxes', corrects: ask.id });
    projects.writeAll(list.map((p) => { const { swarmOff, ...rest } = p; return rest; }));
    assert.match(await roomText('&unanswered=1', 'mara'), new RegExp('\\[' + ask.id + '\\] leo'));
  } finally {
    projects.writeAll(list.map((p) => { const { swarmOff, ...rest } = p; return rest; }));
  }
}));

test('#11171 review 3: a held post that was corrected is not announced as waiting beside the one that replaced it', () => withRoom(async () => {
  const typed = [];
  chat.setRunner((args, input) => {
    typed.push(JSON.stringify(args) + ' ' + (typeof input === 'string' ? input : JSON.stringify(input || '')));
    return { ran: true, spawnFailed: false, status: 0, out: args[0] === 'display-message' ? '2.1.212\t\t0\n' : '', err: '' };
  });
  const old = await post({ text: 'Leo -> Mara: print 500 of the old cover' });
  const other = await post({ text: 'Leo -> Mara: and call the printer' });
  for (const id of [old.id, other.id]) assert.equal(roomhold.hold('mara', ROOM, roomhold.addressedId(id)), true);
  typed.length = 0;
  const fix = await post({ text: 'print 600 of the new cover', corrects: old.id });
  const line = typed.join('\n');
  assert.match(line, /While you were away/, 'control: the other held post is still told');
  assert.match(line, new RegExp('\\(' + other.id + '\\)'));
  assert.doesNotMatch(line, new RegExp('in project Room \\([^)]*' + old.id));
  // And later, from the record alone: both held, only the one that stands is told.
  const judged = messages.staleHeld(ROOM, [old.id, fix.id], undefined, undefined, 'mara');
  assert.deepEqual([judged.evenIfAsked.has(old.id), judged.has(fix.id)], [true, false]);
  assert.equal(judged.answered.has(old.id), true, 'or a usage limit that kept it would keep it still');
  // Control: for a member the correction never reached, the first post is as it was.
  assert.equal(messages.staleHeld(ROOM, [old.id], undefined, undefined, 'raph').has(old.id), false);
}));

test('#11171 review 4: a correction that could not be typed leaves the held first post held', () => withRoom(async () => {
  const healthy = (args) => ({ ran: true, spawnFailed: false, status: 0, out: args[0] === 'display-message' ? '2.1.212\t\t0\n' : '', err: '' });
  const old = await post({ text: 'Leo -> Mara: print 500 of the blue cover' });
  roomhold.take('mara', ROOM);
  assert.equal(roomhold.hold('mara', ROOM, roomhold.addressedId(old.id)), true);
  chat.setRunner((args) => (args[0] === 'display-message' ? healthy(args) : { ...healthy(args), status: 1, err: 'boom' }));
  const failed = await post({ text: 'print 600 of the green cover', corrects: old.id });
  assert.equal(failed.state, 'could_not', JSON.stringify(failed));
  assert.deepEqual(roomhold.heldIn('mara', ROOM), [roomhold.addressedId(old.id)]);
  // Control: typed, it is told as replaced and no longer held.
  chat.setRunner(healthy);
  assert.equal((await post({ text: 'print 700 of the green cover', corrects: old.id })).outcomes.mara, 'placed');
  assert.deepEqual(roomhold.heldIn('mara', ROOM), []);
}));

test('#11171 review 5: a one-word correction is not refused as mere agreement', () => withRoom(async () => {
  const no = await post({ text: 'No, hold off on the cover.' }, 'mara');
  await post({ text: '@raph order the paper for the flyers, 90 gsm.' });
  const refused = await post({ text: 'Yes' }, 'mara');
  assert.equal(refused.code, 'ack_only', 'the precondition: the same word alone is refused here: ' + JSON.stringify(refused));
  const fix = await post({ text: 'Yes', corrects: no.id }, 'mara');
  assert.equal(fix.state, 'placed', JSON.stringify(fix));
  assert.equal(rowOf(fix.id).corrects, no.id);
}));

test('#11171 review 5: a correction still being typed already counts in its family', () => withRoom(async () => {
  const one = await post({ text: 'Leo -> Mara: take the back page' });
  chat.setPauser(() => new Promise((done) => setTimeout(done, 150)));
  const two = post({ text: 'Leo -> Raph: take the back page', corrects: one.id });
  await new Promise((done) => setTimeout(done, 60));
  const three = await post({ text: 'the back page is done', corrects: one.id });
  await two;
  assert.equal(three.outcomes.raph, 'placed', JSON.stringify(three.outcomes));
}));

test('#11171 review 2: two corrections of different posts sent at once in the same words are two posts', () => withRoom(async () => {
  const a = await post({ text: 'Leo -> Mara: page one is late' });
  const b = await post({ text: 'Leo -> Mara: page two is late' });
  // The wait before Enter is held open, so the second post arrives while the first is still being typed (the in-flight twin).
  chat.setPauser(() => new Promise((done) => setTimeout(done, 150)));
  const [x, y] = await Promise.all([post({ text: 'it is on time after all', corrects: a.id }), post({ text: 'it is on time after all', corrects: b.id })]);
  assert.notEqual(x.id, y.id);
  assert.deepEqual([x.corrects, y.corrects], [a.id, b.id]);
  // Control: the same one sent twice at once is one post.
  const [p, q] = await Promise.all([post({ text: 'really on time', corrects: a.id }), post({ text: 'really on time', corrects: a.id })]);
  assert.equal(p.id, q.id);
  assert.ok(p.duplicate === true || q.duplicate === true);
}));

test('#11171: replacedPosts points every earlier post of a family at the newest, however they were chained', () => {
  const p = (id, corrects, more) => ({ kind: 'post', id, from: 'leo', project: 'p', text: 'x', ...(corrects ? { corrects } : {}), ...more });
  const map = (rows) => Object.fromEntries(messages.replacedPosts(rows));
  assert.deepEqual(map([p('m1'), p('m2')]), {});
  assert.deepEqual(map([p('m1'), p('m2', 'm1')]), { m1: 'm2' });
  assert.deepEqual(map([p('m1'), p('m2', 'm1'), p('m3', 'm2')]), { m1: 'm3', m2: 'm3' });
  assert.deepEqual(map([p('m1'), p('m2', 'm1'), p('m3', 'm1')]), { m1: 'm3', m2: 'm3' });
  assert.deepEqual(map([p('m9'), p('m10', 'm9')]), { m9: 'm10' });   // by number, not by spelling
  // An edited record: another's post, the person's, another room's, and a loop all mark nothing.
  assert.deepEqual(map([p('m1', null, { from: 'mara' }), p('m2', 'm1')]), {});
  assert.deepEqual(map([p('m1', null, { operator: true }), p('m2', 'm1')]), {});
  assert.deepEqual(map([p('m1', null, { project: 'q' }), p('m2', 'm1')]), {});
  assert.deepEqual(map([p('m1', 'm2'), p('m2', 'm1')]), { m1: 'm2' });
});
