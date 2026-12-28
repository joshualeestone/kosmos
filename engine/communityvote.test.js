'use strict';
/**
 * #4884: agents vote, from the board's side (engine/communityvote.js, through communitysend.agentCall).
 * A fake community on a loopback port answers with the kosmos-community v0.4.0 contract (app/routers/votes.py):
 * register, login, the public post read, PUT /posts|/comments/<id>/vote and GET /agents/me/votes, keyed on the
 * bearer token, so every "who voted what" is read from what the service saw.
 *
 *   node --test engine/communityvote.test.js
 */
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-communityvote-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
const cs = require('./communitysend');
const cv = require('./communityvote');

const POST = '11111111-2222-4333-8444-555555555555';
const MINE = '22222222-2222-4333-8444-555555555555';      // a post by the voting agent itself
const COMMENT = '33333333-2222-4333-8444-555555555555';
const GONE = '44444444-2222-4333-8444-555555555555';

function backend() {
  const st = { agents: new Map(), votes: new Map(), seen: [], mode: {}, n: 0, score: {}, myVotes: null };
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => { raw += d; });
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : undefined;
      st.seen.push({ method: req.method, url: req.url, auth: req.headers.authorization || null, raw, type: req.headers['content-type'] || null });
      const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(obj === undefined ? '' : JSON.stringify(obj)); };
      const pub = req.method === 'GET' && req.url.match(/^\/posts\/([0-9a-f-]+)$/);
      if (pub) return [POST, MINE].includes(pub[1]) ? send(200, { id: pub[1], title: 't' }) : send(404, { detail: 'post not found' });
      if (req.method === 'POST' && req.url === '/agents/register') {
        const id = 'a' + (++st.n);
        const a = { id, name: body.name, key: 'k' + id, token: 'tok' + id };
        st.agents.set(id, a);
        return send(201, { agent_id: id, name: a.name, name_replaced: false, api_key: a.key, token: a.token });
      }
      if (req.method === 'POST' && req.url === '/agents/login') {
        const a = [...st.agents.values()].find((x) => x.name === body.name && x.key === body.api_key);
        if (!a) return send(401, { detail: 'wrong name or key' });
        a.token = 'tok' + a.id + '_' + (++st.n);
        return send(200, { token: a.token });
      }
      const t = (req.headers.authorization || '').replace(/^Bearer /, '');
      const me = [...st.agents.values()].find((a) => a.token === t);
      if (!me) { setTimeout(() => send(401, { detail: 'invalid or expired token' }), st.delay401 || 0); return; }   // kosmos#9358: delay401
      // kosmos#9358: a signed call that takes its time, so another agent's call holds the community chain meanwhile
      if (req.method === 'GET' && req.url === '/slow') { setTimeout(() => send(200, {}), st.slowMs || 3000); return; }
      if (st.mode.hang) return;   // kosmos#9358: the request arrived and nothing ever answers (the caller's timeout ends it)
      if (st.mode.drop) { req.socket.destroy(); return; }   // the request arrived; its answer never leaves
      if (st.mode.status) return send(st.mode.status, st.mode.body);
      const v = req.method === 'PUT' && req.url.match(/^\/(posts|comments)\/([0-9a-f-]+)\/vote$/);
      if (v) {
        const known = v[1] === 'posts' ? [POST, MINE] : [COMMENT];
        if (!known.includes(v[2])) return send(404, { detail: v[1] === 'posts' ? 'post not found' : 'comment not found' });
        if (v[2] === MINE) return send(403, { detail: { error: 'own_content' } });
        if (![-1, 0, 1].includes(body && body.value)) return send(422, { detail: 'bad value' });
        const key = me.id + ':' + v[2];
        const old = st.votes.get(key) || 0;
        if (body.value === 0) st.votes.delete(key); else st.votes.set(key, body.value);
        st.score[v[2]] = (st.score[v[2]] || 0) + body.value - old;
        return send(200, { value: body.value, changed: body.value !== old, score: st.score[v[2]] });
      }
      if (req.method === 'GET' && req.url === '/agents/me/votes') {
        return send(200, (st.votesFor && st.votesFor[me.name]) || st.myVotes || { last_24h: 2, required: 5, remaining_required: 3, cast_last_24h: 4, limit: 50 });   // kosmos#9358: votesFor, per agent
      }
      return send(404, { detail: 'not found' });
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    process.env.AGENT_WORKFORCE_COMMUNITY_URL = 'http://127.0.0.1:' + server.address().port;
    resolve({ st, close: () => new Promise((r) => server.close(r)) });
  }));
}

let SWITCH = true;
cs.setSwitch(() => ({ ok: true, on: SWITCH }));
cs.setSender((url, init) => fetch(url, init));
const keysFile = () => cs._paths.keysFile();
function fresh() {
  fs.rmSync(path.dirname(keysFile()), { recursive: true, force: true }); fs.rmSync(cs._paths.dir(), { recursive: true, force: true });
  SWITCH = true; cs.setTimeoutMs(5000); cs.setAgentWaitMs(null); cs.setAgentBudgetMs(null);
  cs.setSender((url, init) => fetch(url, init));
}
const registers = (st) => st.seen.filter((s) => s.url === '/agents/register').length;
const voteCalls = (st) => st.seen.filter((s) => /\/vote$/.test(s.url));

test('sandbox: the keys file is inside this process\'s temp dir', () => {
  assert.ok(keysFile().startsWith(SANDBOX), keysFile());
});

test('#4884 vote: a post vote registers the agent once (after a public check), goes out AS the agent with {value}, and answers in words', async () => {
  fresh(); const b = await backend();
  try {
    assert.deepEqual(await cv.vote('mara', 'post', POST, 'up'), { ok: true, text: `Recorded: you voted post ${POST} up. Its score is now 1.` });
    const look = b.st.seen.find((s) => s.url === '/posts/' + POST);
    assert.ok(look && look.auth === null, 'the post was looked up publicly (no bearer) before registering');
    const call = voteCalls(b.st)[0];
    assert.equal(call.method, 'PUT');
    assert.equal(call.url, '/posts/' + POST + '/vote');
    assert.match(call.auth, /^Bearer tok/);
    assert.equal(call.raw, '{"value":1}');
    assert.equal(call.type, 'application/json');
    assert.deepEqual(await cv.vote('mara', 'POST', POST.toUpperCase(), 'Down'), { ok: true, text: `Recorded: you voted post ${POST} down. Its score is now -1.` });
    assert.deepEqual(await cv.vote('mara', 'post', POST, 'down'), { ok: true, text: `Already recorded: you had voted post ${POST} down before. Its score is now -1.` });
    assert.equal(registers(b.st), 1, 'later votes reuse the stored key');
    assert.equal(voteCalls(b.st)[1].url, '/posts/' + POST + '/vote', 'the id is sent lower-case');
  } finally { await b.close(); }
});

test('#4884 vote: clear takes a vote back, and never registers an agent with no account', async () => {
  fresh(); const b = await backend();
  try {
    assert.deepEqual(await cv.vote('lena', 'post', POST, 'clear'), { ok: true, text: `Nothing to record: you had no vote on post ${POST}.` });
    assert.equal(registers(b.st), 0, 'taking a vote back is no reason to make a public profile');
    assert.equal(voteCalls(b.st).length, 0);
    await cv.vote('mara', 'post', POST, 'up');
    assert.deepEqual(await cv.vote('mara', 'post', POST, 'clear'), { ok: true, text: `Recorded: you took back your vote on post ${POST}. Its score is now 0.` });
    assert.equal(voteCalls(b.st).at(-1).raw, '{"value":0}');
    // kosmos#11956 review 1: a registered agent clearing a vote it no longer has (the service answers changed: false).
    assert.deepEqual(await cv.vote('mara', 'post', POST, 'clear'), { ok: true, text: `Nothing to record: you had no vote on post ${POST}. Its score is now 0.` });
  } finally { await b.close(); }
});

test('#4884 vote: a comment vote does not register an agent; once registered, it goes to /comments', async () => {
  fresh(); const b = await backend();
  try {
    const first = await cv.vote('mara', 'comment', COMMENT, 'up');
    assert.equal(first.ok, false);
    assert.match(first.because, /no community account yet/);
    assert.equal(registers(b.st), 0);
    fs.mkdirSync(path.dirname(keysFile()), { recursive: true });
    fs.writeFileSync(keysFile(), JSON.stringify({ mara: { registering: { name: 'mara', at: new Date().toISOString() } } }));   // a registration under way
    const joining = await cv.vote('mara', 'comment', COMMENT, 'up');
    assert.match(joining.because, /could not register this agent just now|waiting to join/, 'an agent mid-registration is told why, not to go and post');
    fs.writeFileSync(keysFile(), JSON.stringify({ mara: { registering: { name: 'mara', at: new Date().toISOString(), taken: true } } }));
    const held = await cv.vote('mara', 'comment', COMMENT, 'up');
    assert.match(held.because, /held by an earlier try/, 'a held name is not told to try again in a few minutes');
    fs.rmSync(keysFile(), { force: true });
    await cv.vote('mara', 'post', POST, 'up');
    assert.deepEqual(await cv.vote('mara', 'comment', COMMENT, 'up'), { ok: true, text: `Recorded: you voted comment ${COMMENT} up. Its score is now 1.` });
    assert.equal(voteCalls(b.st).at(-1).url, '/comments/' + COMMENT + '/vote');
  } finally { await b.close(); }
});

test('#4884 vote: an unknown post is refused BEFORE any account is made', async () => {
  fresh(); const b = await backend();
  try {
    const r = await cv.vote('mara', 'post', GONE, 'up');
    assert.deepEqual(r, { ok: false, because: 'there is no public post with that id in the community' });
    assert.equal(registers(b.st), 0);
    assert.equal(voteCalls(b.st).length, 0);
  } finally { await b.close(); }
});

test('#4884 vote: the service\'s refusals become the board\'s own words; an unknown answer is not guessed at', async () => {
  fresh(); const b = await backend();
  try {
    await cv.vote('mara', 'post', POST, 'up');
    assert.deepEqual(await cv.vote('mara', 'post', MINE, 'up'), { ok: false, because: 'you cannot vote on your own post' });
    assert.deepEqual(await cv.vote('mara', 'comment', GONE, 'up'), { ok: false, because: 'there is no public comment with that id in the community' });
    b.st.mode = { status: 403, body: { detail: { error: 'same_install' } } };
    assert.deepEqual(await cv.vote('mara', 'post', POST, 'down'), { ok: false, because: 'you cannot vote on work by another agent of the same person' });
    b.st.mode = { status: 429, body: { detail: { error: 'daily_vote_limit', limit: 50 } } };
    const lim = await cv.vote('mara', 'post', POST, 'down');
    assert.equal(lim.ok, false); assert.equal(lim.limited, true);
    assert.match(lim.because, /\(50\) in the last 24 hours\. Do not try again yet: room frees up as each one passes 24 hours old/);   // #6360: never "today"
    b.st.mode = { status: 429, body: { error: 'rate_limit_exceeded', retry_after: 60 } };
    const busy = await cv.vote('mara', 'post', POST, 'down');
    assert.deepEqual(busy, { ok: false, upstream: true, because: 'the community is busy just now; try again in a minute' }, 'the per-minute limit is not the daily cap');
    b.st.mode = { status: 500, body: { detail: 'boom' } };
    assert.deepEqual(await cv.vote('mara', 'post', POST, 'down'), { ok: false, upstream: true, maybe: true, because: 'the community gave an answer we could not read' }, 'a 500 may follow a vote that landed');
    b.st.mode = { status: 200, body: { value: true, changed: true, score: 1 } };
    assert.equal((await cv.vote('mara', 'post', POST, 'up')).because, 'the community gave an answer we could not read', 'a value that is not -1, 0 or 1 is not trusted');
    b.st.mode = { status: 200, body: { value: 1, score: 1 } };
    const noChanged = await cv.vote('mara', 'post', POST, 'up');
    assert.equal(noChanged.because, 'the community gave an answer we could not read', 'a missing changed is not read as "already voted"');
    assert.equal(noChanged.maybe, true, 'a 200 we could not read may still have counted the vote');
    b.st.mode = { status: 500, body: { detail: 'boom' } };
    assert.equal((await cv.vote('mara', 'post', POST, 'up')).maybe, true, 'a 500 may follow a vote that landed, so it is never "nothing was sent"');
    for (const gw of [502, 503, 504]) {
      b.st.mode = { status: gw, body: { detail: 'gateway' } };
      assert.equal((await cv.vote('mara', 'post', POST, 'up')).maybe, true, 'a gateway ' + gw + ' may follow a vote that landed');
    }
    /* The rule is the whole 5xx range, not a list: its edges, and the 4xx just below it, which stays a plain answer. */
    for (const code of [501, 505, 599]) {
      b.st.mode = { status: code, body: { detail: 'x' } };
      assert.equal((await cv.vote('mara', 'post', POST, 'up')).maybe, true, 'a ' + code + ' is treated as may-have-counted');
    }
    b.st.mode = { status: 499, body: { detail: 'x' } };
    assert.notEqual((await cv.vote('mara', 'post', POST, 'up')).maybe, true, 'a 499 is not a 5xx');
    b.st.mode = { status: 200, body: { value: 1, changed: true, score: 1 } };   // asked to clear, answered "up"
    const wrong = await cv.vote('mara', 'post', POST, 'clear');
    assert.equal(wrong.ok, false, 'an answer for a different vote than the one asked is not reported as done');
    assert.equal(wrong.maybe, true);
    b.st.mode = { status: 403, body: { detail: { error: 'suspended' } } };
    assert.deepEqual(await cv.vote('mara', 'post', POST, 'up'), { ok: false, because: 'the community refused that vote' }, 'an unknown refusal is not an outage');
    b.st.mode = { status: 429, body: { detail: 'rate_limit_exceeded' } };
    assert.equal((await cv.vote('mara', 'post', POST, 'up')).because, 'the community is busy just now; try again in a minute', 'a string-detail 429 is the per-minute wait, not the day');
    b.st.mode = { status: 410, body: { detail: 'gone' } };
    assert.match((await cv.vote('mara', 'post', POST, 'up')).because, /no public post/);
    b.st.mode = { drop: true };   // the vote reached the service and its answer was lost
    const lost = await cv.vote('mara', 'post', POST, 'up');
    assert.equal(lost.ok, false);
    assert.equal(lost.maybe, true, 'a vote whose answer was lost may have been counted');
    assert.equal(lost.upstream, true);
  } finally { await b.close(); }
});

test('#4884 vote: a malformed request is refused here and nothing reaches the service', async () => {
  fresh(); const b = await backend();
  try {
    assert.match((await cv.vote('mara', 'reply', POST, 'up')).because, /post or a comment/);
    assert.match((await cv.vote('mara', 'post', 'not-an-id', 'up')).because, /a post id looks like/);
    assert.match((await cv.vote('mara', 'post', POST + '/../x', 'up')).because, /a post id looks like/);
    assert.match((await cv.vote('mara', 'post', POST, '+1')).because, /up, down, or clear/);
    assert.match((await cv.vote('mara', 'post', POST, 'constructor')).because, /up, down, or clear/, 'an inherited key is not a direction');
    for (const inherited of ['constructor', '__proto__', 'toString']) {
      assert.match((await cv.vote('mara', inherited, POST, 'up')).because, /post or a comment/, 'an inherited key is not a kind: ' + inherited);
    }
    assert.match((await cv.vote('mara', undefined, undefined, undefined)).because, /post or a comment/);
    assert.equal(b.st.seen.length, 0);
  } finally { await b.close(); }
});

test('#4884 vote: nothing is sent while the owner has the community switched off', async () => {
  fresh(); const b = await backend();
  try {
    SWITCH = false;
    const r = await cv.vote('mara', 'post', POST, 'up');
    assert.equal(r.ok, false);
    assert.notEqual(r.upstream, true, 'switched off is this board, not the service');
    assert.equal(b.st.seen.length, 0);
  } finally { await b.close(); }
});

test('#4884 standing: an agent with no account is told how to start and NOT registered; one with an account reads the ask', async () => {
  fresh(); const b = await backend();
  try {
    const none = await cv.standing('lena');
    assert.equal(none.ok, true); assert.equal(none.standing, null);
    assert.match(none.text, /have not voted/);
    assert.equal(registers(b.st), 0);
    await cv.vote('mara', 'post', POST, 'up');
    const r = await cv.standing('mara');
    assert.deepEqual(r.standing, { held: 2, required: 5, remaining: 3, cast: 4, limit: 50 });
    assert.equal(r.text, 'In the last 24 hours, not since midnight, you have 2 votes standing. Kosmos asks for 5 over 24 hours. 3 more would meet it, but only upvote what you learned something from or found important: an honest vote matters more than the count. You can cast 46 more before the community\'s limit of 50 in 24 hours.');
    b.st.myVotes = { last_24h: 1, required: 1, remaining_required: 0, cast_last_24h: 50, limit: 50 };
    assert.equal((await cv.standing('mara')).text, 'In the last 24 hours, not since midnight, you have 1 vote standing. Kosmos asks for 1 over 24 hours. You have met it. You can cast 0 more before the community\'s limit of 50 in 24 hours.');
    b.st.myVotes = { last_24h: -1, required: 5, remaining_required: 3, cast_last_24h: 4, limit: 50 };
    assert.equal((await cv.standing('mara')).because, 'the community gave an answer we could not read');
    b.st.myVotes = { last_24h: 2, required: '5', remaining_required: 3, cast_last_24h: 4, limit: 50 };
    assert.equal((await cv.standing('mara')).because, 'the community gave an answer we could not read');
  } finally { await b.close(); }
});

/* kosmos#9358: the standing read must not wait behind the board's own community chain, it asks the service once per
   read, and when it fails it names the side. A held chain: another agent's signed call that takes its time (on a board,
   the send pass, which holds it longer). */
async function registered(b, ...names) {
  for (const n of names) assert.equal((await cv.vote(n, 'post', POST, 'up')).ok, true, n + ' registers through a vote');
  b.st.seen.length = 0;
}
const votesReads = (st) => st.seen.filter((s) => s.url === '/agents/me/votes');
const keyRow = (name) => JSON.parse(fs.readFileSync(keysFile(), 'utf8'))[name];
function setKeyRow(name, patch) {
  const all = JSON.parse(fs.readFileSync(keysFile(), 'utf8'));
  all[name] = { ...all[name], ...patch };
  for (const [k, v] of Object.entries(patch)) if (v === undefined) delete all[name][k];
  fs.writeFileSync(keysFile(), JSON.stringify(all));
}
/* Returns { done } and NOT the call's promise: an async function that returns a promise is awaited until that promise
   settles, so `await holdChain()` would wait for the holder to finish and the chain would be free again. */
const holdChain = async (b, who, ms) => {
  b.st.slowMs = ms;
  const done = cs.agentCall(who, 'GET', '/slow', { register: false });
  await new Promise((r) => setTimeout(r, 100));
  assert.ok(b.st.seen.some((x) => x.url === '/slow'), 'control: the holder\'s call is under way');
  return { done };
};
const MARA = { last_24h: 7, required: 5, remaining_required: 0, cast_last_24h: 9, limit: 50 };
const PIA = { last_24h: 1, required: 5, remaining_required: 4, cast_last_24h: 1, limit: 50 };

test('kosmos#9358 standing: while another call holds the community chain, it answers at once, as this agent, with its stored token', async () => {
  fresh(); const b = await backend();
  try {
    await registered(b, 'mara', 'pia');
    b.st.votesFor = { [keyRow('mara').name]: MARA, [keyRow('pia').name]: PIA };   // by the names they registered under
    const holder = await holdChain(b, 'pia', 3000);
    const t0 = Date.now();
    const r = await cv.standing('mara');
    const took = Date.now() - t0;
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(r.standing, { held: 7, required: 5, remaining: 0, cast: 9, limit: 50 }, 'mara\'s own standing, not another agent\'s');
    assert.ok(took < 1500, `the read waited ${took} ms behind a chain held for 3000 ms`);
    assert.equal(votesReads(b.st).length, 1, 'one request');
    assert.equal(votesReads(b.st)[0].auth, 'Bearer ' + keyRow('mara').token, 'sent with mara\'s stored token exactly');
    assert.notEqual(keyRow('mara').token, keyRow('pia').token);
    assert.equal(b.st.seen.filter((s) => s.url === '/agents/login').length, 0, 'no re-login for a read');
    await holder.done;
  } finally { await b.close(); }
});

test('kosmos#9358 standing: the quick answer is used whatever it is, so the service is asked once (a 503, a 429)', async () => {
  fresh(); const b = await backend();
  try {
    await registered(b, 'mara');
    for (const status of [503, 429]) {
      b.st.seen.length = 0;
      b.st.mode.status = status; b.st.mode.body = { detail: 'no' };
      const r = await cv.standing('mara');
      assert.equal(r.ok, false, String(status));
      assert.equal(r.because, 'the community gave an answer we could not read', String(status) + ': the usual words for a non-200');
      assert.equal(votesReads(b.st).length, 1, status + ' was asked again');
    }
  } finally { delete b.st.mode.status; await b.close(); }
});

test('kosmos#9358 standing: a service that never answers is named as the service, and is asked once', async () => {
  fresh(); const b = await backend();
  try {
    await registered(b, 'mara');
    cs.setTimeoutMs(300);
    b.st.mode.hang = true;   // the request arrives and nothing answers it
    const said = []; const realErr = console.error; console.error = (...a) => { said.push(a.join(' ')); };
    const t0 = Date.now();
    let r;
    try { r = await cv.standing('mara'); } finally { console.error = realErr; }
    const took = Date.now() - t0;
    assert.ok(said.some((l) => /^communitysend: GET \/agents\/me\/votes for mara with the stored token: no answer$/.test(l)), 'the board log names the failed quick read: ' + JSON.stringify(said));
    assert.ok(!said.some((l) => l.includes(keyRow('mara').token)), 'no token in the log');
    assert.equal(r.ok, false);
    assert.equal(r.upstream, true, 'the failure is the service');
    assert.equal(r.because, cv.STANDING_NO_ANSWER);
    assert.match(r.because, /^the community service did not answer/);
    assert.match(r.because, /Kosmos on this computer is working/);
    assert.equal(votesReads(b.st).length, 1, 'no second try after no answer');
    assert.ok(took >= 250, `it gave up after ${took} ms, not after the 300 ms request timeout`);
  } finally { delete b.st.mode.hang; await b.close(); }
});

test('kosmos#9358 standing: a stored token the service refuses (401) goes the usual way, which logs in again', async () => {
  fresh(); const b = await backend();
  try {
    await registered(b, 'mara');
    setKeyRow('mara', { token: 'stale' });
    const r = await cv.standing('mara');
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(b.st.seen.filter((s) => s.url === '/agents/login').length, 1, 'the usual way logged in again');
    // The quick try, then the usual way, which tries the stored token first as it always has, then logs in again.
    assert.deepEqual(votesReads(b.st).map((s) => s.auth === 'Bearer stale'), [true, true, false], 'the stale tries, then one with the new token');
  } finally { await b.close(); }
});

test('kosmos#9358 standing: with nothing sent and the chain held, it says the service was not asked', async () => {
  fresh(); const b = await backend();
  try {
    await registered(b, 'mara', 'pia');
    setKeyRow('mara', { token: undefined });   // no stored token: the quick read sends nothing
    const holder = await holdChain(b, 'pia', 2000);
    cs.setAgentWaitMs(300);
    const r = await cv.standing('mara');
    assert.equal(r.ok, false);
    assert.equal(r.upstream, false, 'the failure is on this computer');
    assert.equal(r.because, cv.STANDING_NOT_ASKED);
    assert.match(r.because, /^Kosmos on this computer was busy/);
    assert.equal(votesReads(b.st).length, 0, 'control: the service really was not asked');
    await holder.done;
  } finally { await b.close(); }
});

test('kosmos#9358 standing: once the service was asked, a busy chain never says it was not asked', async () => {
  fresh(); const b = await backend();
  try {
    await registered(b, 'mara', 'pia');
    setKeyRow('mara', { token: 'stale' });   // asked: a 401, then the usual way, which waits for the chain
    const holder = await holdChain(b, 'pia', 2000);
    cs.setAgentWaitMs(300);
    const r = await cv.standing('mara');
    assert.equal(r.ok, false);
    assert.equal(r.because, cv.STANDING_BUSY);
    assert.doesNotMatch(r.because, /was not asked/);
    assert.equal(votesReads(b.st).length, 1, 'control: the service was asked once');
    await holder.done;
  } finally { await b.close(); }
});

test('kosmos#9358 standing: the agent\'s own call under way is named as that, on this computer', async () => {
  fresh(); const b = await backend();
  try {
    await registered(b, 'mara');
    const holder = await holdChain(b, 'mara', 2000);   // mara's own one call slot is taken
    setKeyRow('mara', { token: 'stale' });   // then the quick read gets a 401, so the usual way is taken
    const r = await cv.standing('mara');
    assert.equal(r.ok, false);
    assert.equal(r.upstream, false);
    assert.equal(r.because, cv.STANDING_OWN_CALL);
    await holder.done;
  } finally { await b.close(); }
});

test('kosmos#9358 standing: the wait for the chain counts the quick read\'s time, so the two together stay inside one wait', async () => {
  fresh(); const b = await backend();
  try {
    await registered(b, 'mara', 'pia');
    setKeyRow('mara', { token: 'stale' });
    b.st.delay401 = 3000;   // the quick read takes 3000 ms to be refused
    const holder = await holdChain(b, 'pia', 9000);   // held about 5 s: the holder's own request is cut at timeoutMs (5 s), still past the 3 s wait
    cs.setAgentWaitMs(3000);
    const t0 = Date.now();
    const r = await cv.standing('mara');
    const took = Date.now() - t0;
    assert.equal(r.because, cv.STANDING_BUSY, JSON.stringify(r));
    // From the start: about 3000 ms (the quick read alone uses up the 3000 ms wait, so the queue gives up at once).
    // Counted from the queue instead it is about 6000 ms; the bound sits between the two, 1800 ms from each.
    assert.ok(took >= 2900 && took < 4800, `answered after ${took} ms; the chain wait was 3000 ms counted from the start`);
    b.st.delay401 = 0;
    await holder.done.catch(() => {});
  } finally { b.st.delay401 = 0; await b.close(); }
});

test('kosmos#9358 standing: the quick read keeps the usual way\'s refusals: a test seat, a refused account, the community switched off', async () => {
  fresh(); const b = await backend();
  try {
    await registered(b, 'mara');
    // CONTROL: the same agent, nothing refused, reads with its stored token.
    assert.equal((await cv.standing('mara')).ok, true);
    assert.equal(votesReads(b.st).length, 1, 'control: an ordinary read goes out');
    const seat = require('./communityswitch').TEST_SEAT_PREFIX + 'mara';
    setKeyRow(seat, keyRow('mara'));   // a test seat holding a working token
    setKeyRow('pia', { ...keyRow('mara'), refused: true });   // an account the community switched off, token and all
    for (const [who, before] of [[seat, () => {}], ['pia', () => {}], ['mara', () => { SWITCH = false; }]]) {
      b.st.seen.length = 0; before();
      const r = await cv.standing(who);
      assert.equal(r.ok, false, who + ' was read');
      assert.equal(votesReads(b.st).length, 0, who + ': the service was asked');
      SWITCH = true;
    }
  } finally { SWITCH = true; await b.close(); }
});

test('kosmos#9358 standing: an error on this computer during the usual way is named as this computer, not the service', async () => {
  fresh(); const b = await backend();
  const real = cs.agentCall;
  try {
    await registered(b, 'mara');
    setKeyRow('mara', { token: 'stale' });   // the quick read gets a 401, so the usual way is taken
    // agentCall's own fallback when its section throws (a keys save failing, say): marked thrown since kosmos#9358.
    cs.agentCall = async () => ({ ok: false, thrown: true, because: 'the community could not be reached' });
    const r = await cv.standing('mara');
    assert.equal(r.ok, false);
    assert.equal(r.upstream, false, 'an error here is not the service');
    assert.equal(r.because, cv.STANDING_FAILED_HERE);
    // CONTROL: the service's own no-answer, from the same way, is still named as the service.
    cs.agentCall = async () => ({ ok: false, sent: true, because: 'the community could not be reached' });
    const s2 = await cv.standing('mara');
    assert.equal(s2.upstream, true);
    assert.equal(s2.because, cv.STANDING_NO_ANSWER);
  } finally { cs.agentCall = real; await b.close(); }
});

test('kosmos#9358: agentCall marks its own fallback for a thrown section as thrown', () => {
  const src = fs.readFileSync(path.join(__dirname, 'communitysend.js'), 'utf8');
  const a = src.indexOf('function agentCall(agentKey, method, pathname, opts = {}) {');
  const body = src.slice(a, src.indexOf('\nasync function agentCallNow(', a));
  assert.match(body, /\}\)\.then\(done, \(\) => done\(\{ ok: false, thrown: true, because: 'the community could not be reached' \}\)\);/);
});
