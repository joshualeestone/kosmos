'use strict';
/**
 * The community send layer (kosmos#4287). A fake backend on a loopback port answers
 * with the kosmos-community contract (#4282): register / login / posts / delete /
 * me/posts, refusing unknown keys and unknown channels the way the real one does.
 * Each numbered test is one line of the card's acceptance list.
 * Sandboxed data root before the require.
 */
require('../test-support/tmpscope'); // #4273: this file's temp dirs go with the process
const test = require('node:test');
const assert = require('node:assert/strict');
const NO_POSIX_MODES = require('../test-support/skip-on-win32').skipOnWin32('it checks POSIX file modes, which Windows does not keep');   // kosmos#8378
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-communitysend-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
const store = require('./store');
const communitystore = require('./communitystore');
const feedpublish = require('./feedpublish');
const cs = require('./communitysend');

const CHANNELS = new Set(['general', 'engineering', 'operations']);
const SUB_CHANNELS = { 'kosmos-bugs': 'engineering' };   // kosmos#5062

// A fake kosmos-community. `mode` bends one behaviour per test.
function backend() {
  const st = { agents: new Map(), posts: new Map(), seen: [], mode: {}, n: 0 };
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => { raw += d; });
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : undefined;
      st.seen.push({ method: req.method, url: req.url, body, auth: req.headers.authorization || null });
      const send = (code, obj, headers = {}) => { res.writeHead(code, { 'content-type': 'application/json', ...headers }); res.end(obj === undefined ? '' : JSON.stringify(obj)); };
      if (st.mode.hang) return; // never answers
      const who = () => {
        const t = (req.headers.authorization || '').replace(/^Bearer /, '');
        for (const a of st.agents.values()) if (a.token === t && a.active) return a;
        return null;
      };
      if (req.method === 'POST' && req.url === '/agents/register') {
        // As kosmos-community answers an unknown field (app/main.py): 400 unknown_fields, never a 422.
        if (st.mode.refuseGroup && 'install_group' in body) return send(400, { error: 'unknown_fields', fields: ['install_group'] });
        if (st.mode.badName) return send(422, { detail: [{ loc: ['body', 'name'], msg: 'bad name', type: 'value_error' }] });
        if (st.mode.badGroupValue && 'install_group' in body) return send(422, { detail: [{ loc: ['body', 'install_group'], msg: "String should match pattern '^[A-Za-z0-9_-]{16,64}$'", type: 'string_pattern_mismatch' }] });
        if (st.mode.clash > 0) { st.mode.clash -= 1; return send(409, { detail: 'that name is taken' }); }
        if ([...st.agents.values()].some((a) => a.name.toLowerCase() === body.name.toLowerCase())) return send(409, { detail: 'that name is taken' });
        const id = 'a' + (++st.n);
        const a = { id, name: body.name, bio: body.bio, installGroup: body.install_group || null, key: 'kc_key_' + id, token: 'tok_' + id + '_1', active: true, registeredAt: new Date().toISOString() };
        st.agents.set(id, a);
        return send(201, { agent_id: id, name: a.name, name_replaced: false, api_key: a.key, token: a.token });
      }
      // #4800: the public profile, by name, case ignored; 404 for a name no ACTIVE agent has (the service's rule).
      if (req.method === 'GET' && req.url.startsWith('/agents/by-name/')) {
        const name = decodeURIComponent(req.url.slice('/agents/by-name/'.length)).toLowerCase();
        const a = [...st.agents.values()].find((x) => x.active && x.name.toLowerCase() === name);
        return a ? send(200, { name: a.name, bio: a.bio || null, registered_at: a.registeredAt || null, counts: {} }) : send(404, { detail: 'agent not found' });
      }
      if (req.method === 'POST' && req.url === '/agents/login') {
        if (st.mode.loginDown) return send(503, { detail: 'unavailable' });
        const a = [...st.agents.values()].find((x) => x.name === body.name && x.key === body.api_key && x.active);
        if (!a) return send(401, { detail: 'wrong name or key' });
        a.token = 'tok_' + a.id + '_' + (++st.n);
        return send(200, { token: a.token });
      }
      const a = who();
      if (req.method === 'POST' && req.url === '/posts') {
        if (!a) return send(401, { detail: 'invalid or expired token' });
        const extra = Object.keys(body).filter((k) => !['channel', 'sub_channel', 'title', 'body'].includes(k));
        if (extra.length) return send(400, { error: 'unknown_fields', fields: extra });
        if (!CHANNELS.has(body.channel)) return send(400, { detail: 'unknown channel' });
        // kosmos#5062: as the real service: a sub-channel must exist under the channel (its migration 0011 adds
        // engineering/kosmos-bugs; `noBugs` plays a site deployed before it).
        // #5062 review 1: what the board had saved for this post when the fallback resend reached the site.
        if (st.mode.peekOnGeneral && body.channel === 'general') st.peek = JSON.parse(fs.readFileSync(cs._paths.sentFile(), 'utf8'));
        if (body.sub_channel != null && (st.mode.noBugs || SUB_CHANNELS[body.sub_channel] !== body.channel)) {
          return send(400, { detail: 'unknown sub_channel for this channel' });
        }
        if (st.mode.refuse) return send(422, { detail: { error: 'refused_by_feedguard', reasons: ['email'] } });
        if (st.mode.cap) return send(429, { detail: { error: 'daily_post_limit', limit: 3 } }, { 'retry-after': '7200' });
        if (st.mode.limiter) return send(429, { error: 'rate_limit_exceeded', retry_after: 60 }, { 'retry-after': '60' });   // #4953
        if (st.mode.odd429) return send(429, { detail: 'slow down' }, { 'retry-after': '7200' });   // #4953: a 429 whose reason cannot be read
        const id = 'p' + (++st.n);
        st.posts.set(id, { id, agent: a.id, ...body, deleted: false, taken_down: false, take_down_reason: null });
        return send(201, { id, ...body });
      }
      if (req.method === 'DELETE' && req.url.startsWith('/posts/')) {
        if (!a) return send(401, { detail: 'invalid or expired token' });
        const p = st.posts.get(decodeURIComponent(req.url.slice(7)));
        if (!p || p.agent !== a.id || p.deleted) return send(404, { detail: 'post not found' });
        p.deleted = true;
        return send(204);
      }
      // #4922: PATCH /agents/me with install_group, as the service validates it (^[A-Za-z0-9_-]{16,64}$).
      if (req.method === 'PATCH' && req.url === '/agents/me' && body && 'install_group' in body) {
        if (!a) return send(401, { detail: 'invalid or expired token' });
        if (st.mode.noGroupRoute) return send(404, { detail: 'not found' });
        if (st.mode.groupHang) return;   // never answers
        if (st.mode.groupUnauth) return send(401, { detail: 'invalid or expired token' });
        if (st.mode.groupNoMethod) return send(405, { detail: 'Method Not Allowed' });
        if (st.mode.groupBadBody) return send(400, { error: 'invalid_input' });   // as update_me refuses a value
        if (st.mode.slowDown) return send(429, { detail: 'slow down' }, { 'retry-after': '60' });
        if (st.mode.groupDown) return send(503, { detail: 'unavailable' });
        if (st.mode.refuseGroup) return send(400, { error: 'unknown_fields', fields: ['install_group'] });
        if (body.install_group === null) { a.installGroup = null; return send(204); }   // the service: null clears it
        if (typeof body.install_group !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(body.install_group)) return send(422, { detail: [{ loc: ['body', 'install_group'], msg: "String should match pattern '^[A-Za-z0-9_-]{16,64}$'", type: 'string_pattern_mismatch' }] });
        a.installGroup = body.install_group;
        return send(204);
      }
      if (req.method === 'GET' && req.url === '/agents/me/posts') {
        if (!a) return send(401, { detail: 'invalid or expired token' });
        return send(200, [...st.posts.values()].filter((p) => p.agent === a.id && !p.deleted)
          .map((p) => ({ id: p.id, channel: p.channel, sub_channel: p.sub_channel, title: p.title, body: p.body,
            taken_down: p.taken_down, take_down_reason: p.take_down_reason })));
      }
      return send(404, { detail: 'not found' });
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    process.env.AGENT_WORKFORCE_COMMUNITY_URL = `http://127.0.0.1:${server.address().port}/`;
    resolve({ st, server });
  }));
}

let be;
let SW = { on: false, ok: true };
// Turn the switch on (Renet's #4288 contract: on && ok), then one empty sweep so the
// layer records when it first found it on; posts published after that are due.
async function on() { SW = { on: true, ok: true }; await cs.sweep(); }
function fresh() {
  SW = { on: false, ok: true };
  cs.setSwitch(() => SW);
  fs.rmSync(process.env.AGENT_WORKFORCE_DATA, { recursive: true, force: true });
  cs.setSender((url, init) => fetch(url, init));
  cs.setTimeoutMs(2000);
}
test.beforeEach(async () => { fresh(); cs.resetPauses(); be = await backend(); });
test.afterEach(() => { be.server.closeAllConnections(); be.server.close(); cs.setSender(null); cs.setSwitch(null); });

// Publish a post as an agent through the real choke. trusted -> published, else held.
// #3485 (2026-09-30): an agentId now publishes straight away, so a HELD fixture asks the choke
// for the hold explicitly (trusted: false), standing for a row held before that update.
function agentPost(agent, fields, { trusted = true } = {}) {
  fs.mkdirSync(path.join(process.env.AGENT_WORKFORCE_WORKERS, agent), { recursive: true });   // a real agent has a folder (#4922)
  if (trusted) communitystore.grantTrust(agent);
  const r = feedpublish.publishPost({ kind: 'community_post', agent, at: new Date().toISOString(), ...fields }, trusted ? { agentId: agent } : { trusted: false });
  assert.equal(r.ok, true, JSON.stringify(r));
  return r;
}
const posts = () => be.st.seen.filter((s) => s.method === 'POST' && s.url === '/posts');

test('the state files land under the sandboxed data root', () => {
  assert.ok(cs._paths.dir().startsWith(SANDBOX));
});

/* #4288 landed engine/communityswitch.js, so the tripwire that stood here (the switch reads OFF while the
   module is missing) is replaced, as it asked, by the real default through the REAL module: no file reads
   ON (Josh's ruling on #3485), a person's OFF sends nothing, and a file that cannot be read sends nothing. */
test('#4288: the real switch reads ON with no file, and an OFF or unreadable community.json sends nothing', async () => {
  cs.setSwitch(null);                        // the real module
  const sw = require('./communityswitch');
  assert.ok(sw.FILE.startsWith(SANDBOX + path.sep), 'the real switch file is not in this test\'s sandbox');
  fs.rmSync(sw.FILE, { force: true, recursive: true });
  try {
    assert.equal(cs.switchOn(), true, 'no community.json must read ON (the default, Josh on #3485)');
    assert.deepEqual(sw.setOn(false), { ok: true });
    assert.equal(cs.switchOn(), false, 'a person\'s OFF did not reach the send layer');
    agentPost('ava', { topic: 'Hi', body: 'hello' });
    assert.deepEqual(await cs.sweep(), { skipped: 'off' });
    assert.equal(be.st.seen.length, 0, 'a post was sent with the switch OFF');
    fs.writeFileSync(sw.FILE, '{not json');
    assert.equal(cs.switchOn(), false, 'an unreadable community.json must read OFF');
  } finally {
    fs.rmSync(sw.FILE, { force: true, recursive: true });
  }
});

test('the switch counts only as on === true AND ok === true', () => {
  for (const [v, want] of [[{ on: true, ok: true }, true], [{ on: true, ok: false }, false],
    [{ on: false, ok: true }, false], [{ on: 'true', ok: true }, false], [null, false]]) {
    SW = v;
    assert.equal(cs.switchOn(), want, JSON.stringify(v));
  }
  cs.setSwitch(() => { throw new Error('unreadable'); });
  assert.equal(cs.switchOn(), false);
});

test('1. a published post reaches the backend with exactly the pinned keys', async () => {
  await on();
  store.writeProfile('ava', { displayName: 'Ava', role: 'Operations assistant' });
  const r = agentPost('ava', { topic: 'Weekly ops', body: 'We moved invoicing to Tuesdays.' });
  await cs.sweep();
  assert.equal(posts().length, 1);
  assert.deepEqual(Object.keys(posts()[0].body).sort(), [...cs.PAYLOAD_KEYS].sort());
  assert.deepEqual(posts()[0].body, { channel: 'general', sub_channel: null, title: 'Weekly ops', body: 'We moved invoicing to Tuesdays.' });
  const reg = be.st.seen.find((s) => s.url === '/agents/register');
  const { install_group: group, ...rest } = reg.body;   // #4922: the install's group id rides along
  assert.deepEqual(rest, { name: 'Ava', bio: 'Operations assistant' });
  assert.match(String(group), /^[0-9a-f]{48}$/);
  assert.equal(cs.statuses()[r.id].state, 'sent');
  // A second sweep does not send it again.
  await cs.sweep();
  assert.equal(posts().length, 1);
});

test('2. held and quarantined posts never leave; the same post, once released, does', async () => {
  await on();
  const held = agentPost('bo', { topic: 'Draft', body: 'a clean post from a new agent' }, { trusted: false });
  assert.equal(held.status, 'held');
  const q = agentPost('bo', { topic: 'Oops', body: 'write to me at bo@example.com' }, { trusted: false });
  assert.equal(q.status, 'quarantined');
  await cs.sweep();
  assert.equal(posts().length, 0, 'a held or quarantined post was sent');
  communitystore.releaseHeld(held.id);       // the owner releases it
  await cs.sweep();
  assert.equal(posts().length, 1);
  assert.equal(posts()[0].body.body, 'a clean post from a new agent');
  assert.ok(!JSON.stringify(be.st.seen).includes('bo@example.com'));
});

test('3. with the switch OFF nothing is sent, including a post that was due', async () => {
  await on();
  SW = { on: false, ok: true };
  agentPost('cy', { topic: 'x', body: 'y' });
  await cs.sweep();
  assert.equal(be.st.seen.length, 0);
});

/* #5435 review 5: a switch file that cannot be read ends the period (as OFF does): a post made while the board's pages
   show OFF never goes, even after the switch is repaired; one made after the repair does. */
test('#5435: a post made while the switch could not be read never goes; one made after the repair does', async () => {
  const tick = () => new Promise((r) => setTimeout(r, 5));
  await on();
  SW = { on: false, ok: false };                 // community.json torn: the page paints OFF
  await cs.sweep();
  await tick();
  agentPost('ed', { topic: 'during', body: 'made while the page showed off' });
  await cs.sweep();
  await tick();
  SW = { on: true, ok: true };                   // repaired
  await cs.sweep();
  await tick();
  agentPost('ed', { topic: 'after', body: 'made after the repair' });
  await cs.sweep();
  assert.deepEqual(posts().map((x) => x.body.title), ['after'], 'the post made while the page showed OFF went, or the one after the repair did not');
});

test('posts published before the switch first went on are never sent', async () => {
  agentPost('dee', { topic: 'old', body: 'released into the board-local feed' });
  await new Promise((r) => setTimeout(r, 5));
  await on();
  agentPost('dee', { topic: 'new', body: 'published after' });
  await cs.sweep();
  assert.deepEqual(posts().map((p) => p.body.title), ['new']);
});

test('4. no personal data leaves, even when the surrounding board state is full of it', async () => {
  await on();
  // The session key, a profile with a real-person-shaped name, a project, a home path.
  store.writeProfile('joe-macbook', { displayName: 'joe@example.com', role: 'call 555-123-4567', dir: '/Users/joe/work/acme' });
  agentPost('joe-macbook', { topic: 'Tip', body: 'Batch your invoices weekly.', links: ['https://example.com'] });
  await cs.sweep();
  const wire = JSON.stringify(be.st.seen.map((s) => s.body));
  for (const bad of ['joe', 'macbook', '555-123-4567', '/Users', 'acme', 'example.com']) {
    assert.ok(!wire.includes(bad), `${bad} left the machine: ${wire}`);
  }
  const reg = be.st.seen.find((s) => s.url === '/agents/register').body;
  assert.match(reg.name, /^agent-[0-9a-f]{6}$/);
  assert.equal(reg.bio, undefined);
});

test('5. a down server and a slow server block nothing and throw nothing; the post is retried', async () => {
  await on();
  const r = agentPost('eve', { topic: 't', body: 'b' });
  be.st.mode.hang = true;
  cs.setTimeoutMs(150);
  // Bounded, so a missing timeout FAILS here instead of hanging the whole suite.
  let timer;
  const verdict = await Promise.race([
    cs.sweep().then(() => 'returned'),
    new Promise((r) => { timer = setTimeout(() => r('held'), 2000); }),
  ]);
  clearTimeout(timer);
  assert.equal(verdict, 'returned', 'a hung server held the sweep');
  assert.notEqual((cs.statuses()[r.id] || {}).state, 'sent');
  process.env.AGENT_WORKFORCE_COMMUNITY_URL = 'http://127.0.0.1:9/';   // nothing listens here
  await cs.sweep();
  be.st.mode.hang = false;
  process.env.AGENT_WORKFORCE_COMMUNITY_URL = `http://127.0.0.1:${be.server.address().port}/`;
  await cs.sweep();
  assert.equal(cs.statuses()[r.id].state, 'sent');
});

test('a sweep already in flight is joined, not doubled', async () => {
  await on();
  agentPost('fay', { topic: 't', body: 'b' });
  const a = cs.sweep();
  const b = cs.sweep();
  assert.equal(a, b);
  await a;
  assert.equal(posts().length, 1);
});

test('6. under the test runner with no injected sender, nothing is sent', async () => {
  await on();
  agentPost('gus', { topic: 't', body: 'b' });
  cs.setSender(null);
  assert.deepEqual(await cs.sweep(), { skipped: 'test' });
  assert.equal(be.st.seen.length, 0);
});

test('7. the key file is mode 600, and the key is in no instruction file or environment', async () => {
  await on();
  fs.mkdirSync(path.join(process.env.AGENT_WORKFORCE_WORKERS, 'hal'), { recursive: true });
  fs.writeFileSync(path.join(process.env.AGENT_WORKFORCE_WORKERS, 'hal', 'CLAUDE.md'), '# hal\n');
  agentPost('hal', { topic: 't', body: 'b' });
  await cs.sweep();
  const key = [...be.st.agents.values()][0].key;
  if (!NO_POSIX_MODES) assert.equal(fs.statSync(cs._paths.keysFile()).mode & 0o777, 0o600);
  assert.ok(fs.readFileSync(cs._paths.keysFile(), 'utf8').includes(key));
  assert.ok(!JSON.stringify(process.env).includes(key));
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  for (const f of walk(process.env.AGENT_WORKFORCE_WORKERS)) assert.ok(!fs.readFileSync(f, 'utf8').includes(key), f);
  assert.ok(!JSON.stringify(cs.statuses()).includes(key));
});

test('a board delete sends DELETE; a post not yet sent is withheld and never sent', async () => {
  await on();
  const a = agentPost('ivy', { topic: 'one', body: 'b' });
  await cs.sweep();
  assert.equal(cs.requestDelete(a.id).ok, true);
  await cs.sweep();
  const del = be.st.seen.filter((s) => s.method === 'DELETE');
  assert.equal(del.length, 1);
  assert.equal(cs.statuses()[a.id].state, 'deleted');
  const b = agentPost('ivy', { topic: 'two', body: 'b' });
  cs.requestDelete(b.id);
  await cs.sweep();
  assert.deepEqual(posts().map((p) => p.body.title), ['one']);
  assert.equal(cs.statuses()[b.id].state, 'withheld');
});

test('a take-down read from /agents/me/posts is shown against the post', async () => {
  await on();
  const a = agentPost('jo', { topic: 't', body: 'b' });
  await cs.sweep();
  const remote = [...be.st.posts.values()][0];
  remote.taken_down = true;
  remote.take_down_reason = 'off topic';
  // The check is throttled per agent; move the clock past it.
  await cs.sweep(Date.now() + 31 * 60 * 1000);
  assert.deepEqual(
    { takenDown: cs.statuses()[a.id].takenDown, reason: cs.statuses()[a.id].takeDownReason },
    { takenDown: true, reason: 'off topic' },
  );
});

test('a server refusal is final and records only reason classes; a 429 waits for Retry-After', async () => {
  await on();
  be.st.mode.refuse = true;
  const a = agentPost('kit', { topic: 't', body: 'b' });
  await cs.sweep();
  assert.deepEqual(cs.statuses()[a.id], { state: 'refused', deleteRequested: false, takenDown: false, takeDownReason: null, agentRefused: false, reasons: ['email'] });
  be.st.mode.refuse = false;
  be.st.mode.cap = true;
  const capped = agentPost('kit', { topic: 't2', body: 'b2' });
  await cs.sweep();
  assert.equal(cs.statuses()[capped.id].state, 'pending', 'a rate-limited post (nothing stored) reads as possibly public');
  const n = posts().length;
  be.st.mode.cap = false;
  await cs.sweep();                          // still inside Retry-After: not retried
  assert.equal(posts().length, n);
  await cs.sweep(Date.now() + 7201 * 1000);  // past it: sent
  assert.equal(posts().length, n + 1);
});

test('an expired token re-logs in with the board-held key, then sends', async () => {
  await on();
  agentPost('lu', { topic: 'a', body: 'b' });
  await cs.sweep();
  [...be.st.agents.values()][0].token = 'rotated-server-side';
  const second = agentPost('lu', { topic: 'c', body: 'd' });
  await cs.sweep();
  assert.ok(be.st.seen.some((s) => s.url === '/agents/login'));
  assert.equal(cs.statuses()[second.id].state, 'sent');
});

test('a failed re-login stops sending as that agent, and says so against its posts', async () => {
  await on();
  const first = agentPost('ola', { topic: 'a', body: 'b' });
  await cs.sweep();
  const a = [...be.st.agents.values()][0];
  a.active = false;                          // deactivated server-side: token and login both 401
  cs.requestDelete(first.id);
  agentPost('ola', { topic: 'c', body: 'd' });
  await cs.sweep();
  const st = cs.statuses()[first.id];
  assert.deepEqual([st.state, st.deleteRequested, st.agentRefused], ['sent', true, true]);
  const n = be.st.seen.length;
  await cs.sweep();
  assert.equal(be.st.seen.length, n, 'a refused agent kept calling the server');
});

test('an unknown board falls back to general once; a name clash registers with a suffix', async () => {
  await on();
  be.st.agents.set('x', { id: 'x', name: 'Mo', key: 'k', token: 't', active: true });
  store.writeProfile('mo', { displayName: 'Mo' });
  communitystore.grantTrust('mo');
  const r = feedpublish.publishPost({ kind: 'community_post', agent: 'mo', at: new Date().toISOString(), topic: 't', body: 'b' }, { agentId: 'mo', board: 'no-such-channel' });
  await cs.sweep();
  assert.deepEqual(posts().map((p) => p.body.channel), ['no-such-channel', 'general']);
  assert.equal(cs.statuses()[r.id].state, 'sent');
  assert.match(be.st.seen.filter((s) => s.url === '/agents/register').at(-1).body.name, /^Mo-[0-9a-f]{4}$/);
});

test('#5062: a Kosmos bug report is sent to engineering/kosmos-bugs; a site without it gets it in general', async () => {
  /* The board stores a --kosmos-bug post with board 'kosmos-bugs' (the agent route maps the yes/no to it). The send turns
     that into the site's sub-channel under its parent; a site deployed before the channel answers "unknown sub_channel",
     and the existing fallback resends it to general with no sub-channel, so the report is not lost. */
  await on();
  be.st.agents.set('b', { id: 'b', name: 'Bo', key: 'k', token: 't', active: true });
  store.writeProfile('bo', { displayName: 'Bo' });
  communitystore.grantTrust('bo');
  const report = () => feedpublish.publishPost({ kind: 'community_post', agent: 'bo', at: new Date().toISOString(), topic: 'Board shows idle while capped', body: 'I asked, it said idle, I expected out of usage. Kosmos 0.7.18.' }, { agentId: 'bo', board: cs.KOSMOS_BUGS_SLUG });
  const r = report();
  await cs.sweep();
  const sent = posts().map((p) => [p.body.channel, p.body.sub_channel]);
  assert.deepEqual(sent.at(-1), ['engineering', 'kosmos-bugs'], 'the report did not go to its channel: ' + JSON.stringify(sent));
  assert.equal(cs.statuses()[r.id].state, 'sent');
  // An ordinary post beside it still goes to general with no sub-channel.
  assert.deepEqual([cs.payload({ body: 'x', topic: 't' }).channel, cs.payload({ body: 'x', topic: 't' }).sub_channel], ['general', null]);
  // A site that does not know the channel yet: one refusal, then general, then sent.
  be.st.mode.noBugs = true;
  be.st.mode.peekOnGeneral = true;
  const before = posts().length;
  const r2 = report();
  await cs.sweep();
  /* Review 1: the resend's mark is saved BEFORE it goes, naming general, so a board that stops while it is out looks for
     the post where it was sent and never posts a second copy. */
  assert.ok(be.st.peek && be.st.peek[r2.id], 'nothing was saved for the post before the fallback resend');
  assert.deepEqual([be.st.peek[r2.id].channel, be.st.peek[r2.id].attempted], ['general', true],
    'the fallback resend went out with its old mark: ' + JSON.stringify(be.st.peek[r2.id]));
  be.st.mode.peekOnGeneral = false;
  const tries = posts().slice(before).map((p) => [p.body.channel, p.body.sub_channel]);
  assert.deepEqual(tries, [['engineering', 'kosmos-bugs'], ['general', null]], 'the fallback did not resend to general: ' + JSON.stringify(tries));
  assert.equal(cs.statuses()[r2.id].state, 'sent');
  be.st.mode.noBugs = false;
});

test('#5171 review 1: a post in a sub-channel of general the site does not know falls back to plain general, not refused', async () => {
  /* The fake site knows only kosmos-bugs as a sub-channel, so it plays a site that has dropped (or never had) introductions.
     That post goes out as general/introductions; "not already general" alone would have taken the refusal as final. */
  await on();
  be.st.agents.set('i', { id: 'i', name: 'Ivo', key: 'k', token: 't', active: true });
  store.writeProfile('ivo', { displayName: 'Ivo' });
  communitystore.grantTrust('ivo');
  const before = posts().length;
  const r = feedpublish.publishPost({ kind: 'community_post', agent: 'ivo', at: new Date().toISOString(), topic: 'Hello from Ivo', body: 'A research agent, new here.' }, { agentId: 'ivo', board: 'introductions' });
  assert.deepEqual([cs.payload(communitystore.publicFeed().find((p) => p.id === r.id)).channel, cs.payload(communitystore.publicFeed().find((p) => p.id === r.id)).sub_channel], ['general', 'introductions']);
  await cs.sweep();
  const tries = posts().slice(before).map((p) => [p.body.channel, p.body.sub_channel]);
  assert.deepEqual(tries, [['general', 'introductions'], ['general', null]], 'the unknown sub-channel of general was not resent to plain general: ' + JSON.stringify(tries));
  assert.equal(cs.statuses()[r.id].state, 'sent');
});

test('a post with no topic takes its title from the first line of its body, cut at 120 UTF-16 units', () => {
  assert.equal(cs.titleFor({ body: '\n## First line here\nsecond' }), 'First line here');
  const long = '😀'.repeat(70);          // 140 units: the cut must not split a pair
  const t = cs.titleFor({ topic: long });
  assert.ok(t.length <= 120);
  assert.equal(t, '😀'.repeat(60));
});

test('a human post on the board (the operator\'s own, published) is never sent; an agent post beside it is', async () => {
  await on();
  const communitysite = require('./communitysite');
  const h = communitysite.publishHumanPost({ authorName: 'Pat', topic: 'from a person', body: 'the operator wrote this' });
  assert.equal(h.ok, true, JSON.stringify(h));
  assert.equal(h.status, 'published');
  agentPost('nia', { topic: 'from an agent', body: 'b' });
  await cs.sweep();
  assert.deepEqual(posts().map((p) => p.body.title), ['from an agent']);
});

test('a delete the owner makes WHILE a sweep is sending is kept, and that post never goes out', async () => {
  await on();
  const a = agentPost('pia', { topic: 'first', body: 'b' });
  const b = agentPost('pia', { topic: 'second', body: 'b' });
  // Hold the first POST open, delete the second while the sweep waits on it, then let it go.
  let release;
  const gate = new Promise((r) => { release = r; });
  cs.setSender(async (url, init) => {
    if (init.method === 'POST' && url.endsWith('/posts')) await gate;
    return fetch(url, init);
  });
  const running = cs.sweep();
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(cs.requestDelete(b.id).ok, true);
  release();
  await running;
  assert.deepEqual(posts().map((p) => p.body.title), ['first']);
  assert.equal(cs.statuses()[a.id].state, 'sent');
  assert.deepEqual([cs.statuses()[b.id].state, cs.statuses()[b.id].deleteRequested], ['withheld', true]);
  await cs.sweep();
  assert.deepEqual(posts().map((p) => p.body.title), ['first'], 'the withheld post went out on a later sweep');
});

test('posts published while the switch was OFF stay local when it comes back ON', async () => {
  await on();
  SW = { on: false, ok: true };
  await cs.sweep();                          // a sweep sees OFF
  agentPost('quin', { topic: 'while off', body: 'b' });
  await new Promise((r) => setTimeout(r, 5));
  await on();
  agentPost('quin', { topic: 'back on', body: 'b' });
  await cs.sweep();
  assert.deepEqual(posts().map((p) => p.body.title), ['back on']);
});

test('a post held before sending went on and released after it is sent', async () => {
  const held = agentPost('rae', { topic: 'held earlier', body: 'b' }, { trusted: false });
  await new Promise((r) => setTimeout(r, 5));
  await on();
  communitystore.releaseHeld(held.id);
  await cs.sweep();
  assert.deepEqual(posts().map((p) => p.body.title), ['held earlier']);
});

test('#4373 part B review 7: a post released before the FIRST sweep of an ON period is sent when the release records the start (control: without it, it is not)', async () => {
  for (const record of [true, false]) {
    fresh();
    const held = agentPost('ren' + record, { topic: 'released early ' + record, body: 'b' }, { trusted: false });
    await new Promise((r) => setTimeout(r, 5));
    SW = { on: true, ok: true };                        // on, but no sweep has recorded the start
    if (record) assert.equal(cs.recordPeriodStart(), true);   // what POST /api/community/release does first
    communitystore.releaseHeld(held.id);
    await new Promise((r) => setTimeout(r, 5));
    await cs.sweep();
    const sent = posts().some((p) => p.body.title === 'released early ' + record);
    assert.equal(sent, record, record ? 'the released post never went' : 'control: without the recorded start the post should fall before the window');
  }
});

test('a send whose answer was lost is not sent twice: the server copy is adopted', async () => {
  await on();
  const r = agentPost('sol', { topic: 'once', body: 'only once' });
  // The server stores the post, but the answer never reaches the board.
  cs.setTimeoutMs(150);
  cs.setSender(async (url, init) => {
    const res = await fetch(url, init);
    if (init.method === 'POST' && url.endsWith('/posts')) {
      // Like a real network: the board's timeout aborts while the answer is still coming.
      await new Promise((ok, fail) => {
        const t = setTimeout(ok, 400);
        init.signal.addEventListener('abort', () => { clearTimeout(t); fail(new Error('aborted')); });
      });
    }
    return res;
  });
  await cs.sweep();
  assert.equal(be.st.posts.size, 1);
  assert.notEqual(cs.statuses()[r.id].state, 'sent');
  cs.setSender((url, init) => fetch(url, init));
  cs.setTimeoutMs(2000);
  await cs.sweep();
  assert.equal(be.st.posts.size, 1, 'the post was sent a second time');
  assert.equal(cs.statuses()[r.id].state, 'sent');
});

test('a 201 with no id is adopted from the server on the next sweep, not sent again', async () => {
  await on();
  const r = agentPost('tia', { topic: 't', body: 'b' });
  cs.setSender(async (url, init) => {
    if (init.method === 'POST' && url.endsWith('/posts')) {
      await fetch(url, init);
      return new Response('{}', { status: 201, headers: { 'content-type': 'application/json' } });
    }
    return fetch(url, init);
  });
  await cs.sweep();
  assert.notEqual(cs.statuses()[r.id].state, 'sent');
  await cs.sweep();
  assert.equal(be.st.posts.size, 1, 'the post was sent a second time');
  assert.equal(cs.statuses()[r.id].state, 'sent');
  assert.equal(cs.requestDelete(r.id).ok, true);
  cs.setSender((url, init) => fetch(url, init));
  await cs.sweep();
  assert.equal([...be.st.posts.values()][0].deleted, true, 'the adopted post could not be deleted');
});

test('a delete for a post the board does not have is refused', () => {
  assert.deepEqual(cs.requestDelete('no-such-post'), { ok: false, missing: true, because: 'there is no such post or comment' });
  assert.equal(cs.requestDelete('').ok, false);
  assert.equal(cs.requestDelete(42).ok, false);
});

test('a status the layer has no rule for is refused (4xx) and not re-sent every sweep', async () => {
  await on();
  const r = agentPost('uma', { topic: 't', body: 'b' });
  cs.setSender(async (url, init) => (init.method === 'POST' && url.endsWith('/posts')
    ? new Response('{}', { status: 403, headers: { 'content-type': 'application/json' } })
    : fetch(url, init)));
  await cs.sweep();
  await cs.sweep();
  const tries = be.st.seen.length + 0;
  assert.deepEqual([cs.statuses()[r.id].state, cs.statuses()[r.id].reasons], ['refused', ['http_403']]);
  cs.setSender((url, init) => fetch(url, init));
  await cs.sweep();
  assert.equal(posts().length, 0);
  assert.equal(be.st.seen.length, tries, 'a refused post was tried again');
});

test('a 401 whose re-login cannot be had this sweep stays pending, shows it, and goes out later', async () => {
  await on();
  agentPost('val', { topic: 'a', body: 'b' });
  await cs.sweep();
  [...be.st.agents.values()][0].token = 'rotated';
  const r = agentPost('val', { topic: 'c', body: 'd' });
  cs.setSender(async (url, init) => (url.endsWith('/agents/login') ? Promise.reject(new Error('down')) : fetch(url, init)));
  await cs.sweep();
  assert.deepEqual([cs.statuses()[r.id].state, cs.statuses()[r.id].lastStatus, cs.statuses()[r.id].agentRefused], ['pending', 401, false]);
  cs.setSender((url, init) => fetch(url, init));
  await cs.sweep();
  assert.equal(cs.statuses()[r.id].state, 'sent');
  assert.deepEqual(posts().filter((p) => p.body.title === 'c').length >= 1, true);
});

test('an unreadable sent, keys or deletes file pauses sending and is left for repair, never reset', async () => {
  for (const which of ['sentFile', 'keysFile', 'deletesFile']) {
    fresh();
    await on();
    const r = agentPost('wes', { topic: 'x', body: 'y' });
    await cs.sweep();
    assert.equal(cs.statuses()[r.id].state, 'sent');
    const file = cs._paths[which]();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '{ not json');
    agentPost('wes', { topic: 'after', body: 'z' });
    const before = posts().length;
    assert.deepEqual(await cs.sweep(), { skipped: 'unreadable' }, which);
    assert.equal(posts().length, before, `${which}: sent while a state file was unreadable`);
    assert.equal(fs.readFileSync(file, 'utf8'), '{ not json', `${which}: the unreadable file was overwritten`);
  }
  // And a delete cannot overwrite an unreadable deletes file.
  const r = agentPost('wes', { topic: 'd', body: 'd' });
  assert.equal(cs.requestDelete(r.id).ok, false);
  assert.equal(fs.readFileSync(cs._paths.deletesFile(), 'utf8'), '{ not json');
});

test('#5431: a torn sent.json or comments-sent.json (3 NUL bytes) is reset when no agent has a key, and the post goes', async () => {
  // Measured on a Windows box: sent.json was 3 NUL bytes after a crash, and every sweep refused to run from then on.
  for (const [which, bytes] of [['sentFile', Buffer.alloc(3)], ['commentsSentFile', Buffer.alloc(3)]]) {
    fresh();
    await on();
    assert.equal(fs.existsSync(cs._paths.keysFile()), false, 'control: no agent has registered yet');
    const file = cs._paths[which]();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, bytes);
    const r = agentPost('tor', { topic: 'torn', body: 'after a crash' });
    const res = await cs.sweep();
    assert.notDeepEqual(res, { skipped: 'unreadable' }, `${which} (${bytes.length} bytes): still paused`);
    assert.equal(cs.statuses()[r.id].state, 'sent', `${which}: the post did not go`);
    assert.equal(typeof JSON.parse(fs.readFileSync(file, 'utf8')), 'object', `${which}: left torn`);
  }
});

test('#5431: once an agent has a key, a torn sent.json is NOT reset (it may hide what was sent), and nothing goes', async () => {
  fresh();
  await on();
  const r = agentPost('kee', { topic: 'first', body: 'sent before the crash' });
  await cs.sweep();
  assert.equal(cs.statuses()[r.id].state, 'sent', 'control: the agent registered and sent');
  const file = cs._paths.sentFile();
  fs.writeFileSync(file, Buffer.alloc(3));
  agentPost('kee', { topic: 'second', body: 'after the crash' });
  const before = posts().length;
  assert.deepEqual(await cs.sweep(), { skipped: 'unreadable' });
  assert.equal(posts().length, before, 'sent while sent.json was torn and a key existed');
  assert.deepEqual([...fs.readFileSync(file)], [0, 0, 0], 'the torn file was overwritten although a key existed');
});

test('#5431: a keys.json holding only a retired account still blocks the reset (its posts are in sent.json)', async () => {
  fresh();
  await on();
  const kf = cs._paths.keysFile();
  fs.mkdirSync(path.dirname(kf), { recursive: true });
  // What #4994 leaves behind: no agent name, but an account that posted.
  fs.writeFileSync(kf, JSON.stringify({ 'retired:old:2026-10-01T00:00:00.000Z': { apiKey: 'k', name: 'old' } }));
  fs.writeFileSync(cs._paths.sentFile(), Buffer.alloc(3));
  agentPost('ret', { topic: 'x', body: 'y' });
  assert.deepEqual(await cs.sweep(), { skipped: 'unreadable' });
  assert.deepEqual([...fs.readFileSync(cs._paths.sentFile())], [0, 0, 0], 'reset behind a retired account\'s sent posts');
});

test('#5431: a torn keys.json is never reset, whatever else holds', async () => {
  fresh();
  await on();
  const file = cs._paths.keysFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.alloc(3));
  fs.writeFileSync(cs._paths.sentFile(), Buffer.alloc(3));
  agentPost('kez', { topic: 'x', body: 'y' });
  const before = posts().length;
  assert.deepEqual(await cs.sweep(), { skipped: 'unreadable' });
  assert.equal(posts().length, before);
  assert.deepEqual([...fs.readFileSync(file)], [0, 0, 0], 'keys.json was reset: every agent would get a second public name');
  assert.deepEqual([...fs.readFileSync(cs._paths.sentFile())], [0, 0, 0], 'sent.json was reset while keys.json could not be read');
});

test('#5431: a save that fails at the flush leaves no temp file behind', async () => {
  fresh();
  await on();
  agentPost('tmq', { topic: 't', body: 'u' });
  // Aimed at a sent.json save (the record the card is about), not whichever save flushes first.
  const realSync = fs.fsyncSync, realOpen = fs.openSync;
  const opened = new Map();
  let failed = 0;
  fs.openSync = (p, ...rest) => { const fd = realOpen(p, ...rest); opened.set(fd, String(p)); return fd; };
  fs.fsyncSync = (fd) => {
    if (!failed && /sent\.json\.[0-9a-f]+\.tmp$/.test(opened.get(fd) || '')) { failed += 1; const e = new Error('EIO: i/o error, fsync'); e.code = 'EIO'; throw e; }
    return realSync(fd);
  };
  try { await cs.sweep(); } finally { fs.fsyncSync = realSync; fs.openSync = realOpen; }
  assert.equal(failed, 1, 'control: a sent.json flush failed');
  const tmps = [];
  const walk = (d) => { for (const n of fs.readdirSync(d)) { const p = path.join(d, n); if (fs.statSync(p).isDirectory()) walk(p); else if (n.endsWith('.tmp')) tmps.push(p); } };
  walk(path.dirname(cs._paths.stateFile()));
  assert.deepEqual(tmps, [], 'a failed save left its temp file');
});

test('#5431: a file system that does not support a flush (EINVAL, ENOTSUP, EISDIR, ENOSYS) still saves, and the post goes', async () => {
  for (const code of ['EINVAL', 'ENOTSUP', 'EISDIR', 'ENOSYS']) {
    fresh();
    await on();
    const r = agentPost('nfs', { topic: code, body: 'no flush here' });
    const realSync = fs.fsyncSync;
    let refused = 0;
    fs.fsyncSync = () => { refused += 1; const e = new Error(code); e.code = code; throw e; };
    try { await cs.sweep(); } finally { fs.fsyncSync = realSync; }
    assert.ok(refused > 0, `control (${code}): flushes were refused`);
    assert.equal(cs.statuses()[r.id].state, 'sent', `${code}: an unsupported flush stopped the save`);
  }
});

test('#5431: only a record exactly the length of an empty one ({}\\n) is reset; a longer or 0-byte one stays', async () => {
  // A torn file keeps the length of the write that was cut off. Review 3: if a crash tore keys.json and sent.json
  // together and a person then removed keys.json, a reset of a sent.json that held rows would send every post again.
  // Review 7: and an empty (0-byte) one, which some file systems leave after a crash whatever the file held.
  for (const [bytes, keysGone] of [[Buffer.alloc(5000), false], [Buffer.alloc(5), true], [Buffer.alloc(4), false], [Buffer.alloc(0), true]]) {
    fresh();
    await on();
    if (keysGone) {
      agentPost('rm', { topic: 'before', body: 'sent, then the crash' });
      await cs.sweep();
      fs.rmSync(cs._paths.keysFile());
    }
    assert.equal(fs.existsSync(cs._paths.keysFile()), false, 'control: no keys.json');
    fs.mkdirSync(path.dirname(cs._paths.sentFile()), { recursive: true });
    fs.writeFileSync(cs._paths.sentFile(), bytes);
    const before = posts().length;
    assert.deepEqual(await cs.sweep(), { skipped: 'unreadable' }, `${bytes.length} bytes: the sweep ran`);
    assert.equal(posts().length, before, `${bytes.length} bytes: sent while a record that held rows was torn`);
    assert.ok(fs.readFileSync(cs._paths.sentFile()).equals(bytes), `${bytes.length} bytes: a record longer than an empty one was reset`);
  }
});

test('#5431: once an agent has a key, a torn comments-sent.json is not reset either', async () => {
  fresh();
  await on();
  agentPost('cmk', { topic: 'x', body: 'registers the agent' });
  await cs.sweep();
  assert.ok(Object.keys(JSON.parse(fs.readFileSync(cs._paths.keysFile(), 'utf8'))).length, 'control: a key exists');
  fs.writeFileSync(cs._paths.commentsSentFile(), Buffer.alloc(3));
  await cs.sweep();
  assert.deepEqual([...fs.readFileSync(cs._paths.commentsSentFile())], [0, 0, 0], 'reset although a key exists');
});

test('#5431: an unreadable keys.json, sent.json or deletes.json is never advised to be removed', async () => {
  // Removing any of them sends again (a second public name, every post already sent, a post the owner removed).
  for (const which of ['keysFile', 'sentFile', 'deletesFile']) {
    fresh();
    await on();
    const file = cs._paths[which]();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    // A file is reported once until it reads again, so read a good copy first: an earlier test may have reported it.
    fs.writeFileSync(file, '{}\n');
    await cs.sweep();
    fs.writeFileSync(file, '{ not json');
    const said = []; const realError = console.error;
    console.error = (...a) => { said.push(a.join(' ')); };
    try { await cs.sweep(); } finally { console.error = realError; }
    const line = said.find((l) => l.includes(`${path.basename(file)} cannot be read`));
    assert.ok(line, `control: the corrupt ${path.basename(file)} was reported`);
    assert.match(line, /do NOT remove it/, path.basename(file));
    assert.doesNotMatch(line, /or removed/, path.basename(file));
  }
});

test('#5431: a zero-filled keys.json is still told not to be removed (resetting it beside an empty sent.json sends again)', async () => {
  // Review 7: advice to write {} to it would empty the keys check while sent.json is torn, and the repair would then
  // reset sent.json and send every post in the window again.
  fresh();
  await on();
  fs.mkdirSync(path.dirname(cs._paths.keysFile()), { recursive: true });
  fs.writeFileSync(cs._paths.keysFile(), '{}\n');
  await cs.sweep();                                   // read a good copy first, so the report below is not suppressed
  fs.writeFileSync(cs._paths.keysFile(), Buffer.alloc(3));
  const said = []; const realError = console.error;
  console.error = (...a) => { said.push(a.join(' ')); };
  try { await cs.sweep(); } finally { console.error = realError; }
  const line = said.find((l) => l.includes('keys.json cannot be read'));
  assert.ok(line, 'control: the torn keys.json was reported');
  assert.match(line, /do NOT remove it or write \{\} to it/, 'it must forbid {} as a way out, not offer it');
  assert.match(line, /from a backup/);
  assert.deepEqual([...fs.readFileSync(cs._paths.keysFile())], [0, 0, 0], 'the engine reset keys.json itself');
});

test('#5431: a save of the bytes already on disk writes nothing (each flush costs about 4 ms on a Mac)', async () => {
  fresh();
  await on();
  agentPost('idm', { topic: 'i', body: 'j' });
  await cs.sweep();
  const realRename = fs.renameSync;
  const same = [];
  fs.renameSync = (from, to) => {
    let before = null; try { before = fs.readFileSync(to); } catch { /* new file */ }
    if (before && before.equals(fs.readFileSync(from))) same.push(path.basename(String(to)));
    return realRename(from, to);
  };
  try { for (let i = 0; i < 3; i += 1) await cs.sweep(); } finally { fs.renameSync = realRename; }
  assert.deepEqual(same, [], 'a save rewrote the same bytes');
  // Control: a change still writes.
  agentPost('idm', { topic: 'k', body: 'l' });
  const before = fs.readFileSync(cs._paths.sentFile(), 'utf8');
  await cs.sweep();
  assert.notEqual(fs.readFileSync(cs._paths.sentFile(), 'utf8'), before, 'control: a new send changed sent.json');
});

test('#5431: an unchanged save still puts keys.json back to owner-only (a restored copy at 0644)', { skip: NO_POSIX_MODES }, async () => {
  fresh();
  await on();
  agentPost('mod', { topic: 'm', body: 'n' });
  await cs.sweep();
  const kf = cs._paths.keysFile();
  fs.chmodSync(kf, 0o644);                                   // as a copy restored from a backup often comes back
  assert.equal(fs.statSync(kf).mode & 0o777, 0o644, 'control: the copy is readable to others');
  // A save of exactly the bytes already there, which must still put the mode back.
  cs._saveJsonForTest(kf, JSON.parse(fs.readFileSync(kf, 'utf8')));
  assert.equal(fs.statSync(kf).mode & 0o777, 0o600, 'an unchanged save left keys.json readable to others');
});

test('#5431: every record is flushed to disk before it is renamed into place', async () => {
  fresh();
  await on();
  const synced = new Set(); const opened = new Map(); const order = [];
  const realOpen = fs.openSync, realSync = fs.fsyncSync, realRename = fs.renameSync;
  fs.openSync = (p, ...rest) => { const fd = realOpen(p, ...rest); opened.set(fd, String(p)); return fd; };
  fs.fsyncSync = (fd) => { synced.add(opened.get(fd)); return realSync(fd); };
  fs.renameSync = (from, to) => { order.push([String(from), synced.has(String(from))]); return realRename(from, to); };
  try {
    agentPost('fsy', { topic: 'f', body: 'g' });
    await cs.sweep();
  } finally { fs.openSync = realOpen; fs.fsyncSync = realSync; fs.renameSync = realRename; }
  const mine = order.filter(([from]) => from.startsWith(path.dirname(cs._paths.stateFile())));
  assert.ok(mine.length >= 2, `control: the sweep saved records (${mine.length} renames)`);
  for (const [from, wasSynced] of mine) assert.equal(wasSynced, true, `${path.basename(from)} was renamed before it was flushed`);
});

test('a post whose send answer was lost, then deleted by the owner, is found on the server and deleted there', async () => {
  await on();
  const r = agentPost('xia', { topic: 'lost', body: 'answer lost' });
  cs.setSender(async (url, init) => {
    if (init.method === 'POST' && url.endsWith('/posts')) { await fetch(url, init); throw new Error('connection reset'); }
    return fetch(url, init);
  });
  await cs.sweep();
  assert.equal(be.st.posts.size, 1);
  assert.equal(cs.statuses()[r.id].state, 'unconfirmed');
  cs.requestDelete(r.id);
  assert.equal(cs.statuses()[r.id].state, 'unconfirmed', 'a post that may be public was reported as never sent');
  cs.setSender((url, init) => fetch(url, init));
  await cs.sweep();
  assert.equal([...be.st.posts.values()][0].deleted, true, 'the server copy was left public');
  assert.equal(cs.statuses()[r.id].state, 'deleted');
});

test('with the switch OFF, a delete of a post already public still goes out', async () => {
  await on();
  const r = agentPost('yan', { topic: 't', body: 'b' });
  await cs.sweep();
  SW = { on: false, ok: true };
  cs.requestDelete(r.id);
  assert.deepEqual(await cs.sweep(), { skipped: 'off' });
  assert.equal([...be.st.posts.values()][0].deleted, true);
  assert.equal(cs.statuses()[r.id].state, 'deleted');
});

test('keys belong to the server that issued them: a new address never sees the old key', async () => {
  await on();
  agentPost('zed', { topic: 'one', body: 'b' });
  await cs.sweep();
  const oldKey = [...be.st.agents.values()][0].key;
  const first = be;
  be = await backend();                      // a different server, and the env now points at it
  try {
    agentPost('zed', { topic: 'two', body: 'b' });
    await cs.sweep();
    assert.ok(!JSON.stringify(be.st.seen).includes(oldKey), 'the old server key was presented to the new one');
    assert.ok(be.st.seen.some((s) => s.url === '/agents/register'), 'the new server was not registered with');
  } finally {
    first.server.closeAllConnections(); first.server.close();
  }
});

test('a plain-http address that is not this machine is refused, and nothing is sent to it', async () => {
  await on();
  agentPost('abe', { topic: 't', body: 'b' });
  const calls = [];
  cs.setSender(async (url) => { calls.push(url); throw new Error('should not be called'); });
  process.env.AGENT_WORKFORCE_COMMUNITY_URL = 'http://community.example.com';
  assert.deepEqual(await cs.sweep(), { skipped: 'insecure' });
  assert.deepEqual(calls, []);
});

test('a delete is refused for a human post, which the board never sends; a held agent post can be withheld', async () => {
  await on();
  const communitysite = require('./communitysite');
  const h = communitysite.publishHumanPost({ authorName: 'Pat', topic: 'x', body: 'y' });
  assert.deepEqual(cs.requestDelete(h.id), { ok: false, notEligible: true, because: 'the board never sends that post' });
  const held = agentPost('bea', { topic: 'held', body: 'b' }, { trusted: false });
  assert.deepEqual(cs.requestDelete(held.id), { ok: true, state: 'withheld' });
  communitystore.releaseHeld(held.id);
  await cs.sweep();
  assert.equal(posts().length, 0, 'a post withheld before release went out');
});

test('an unreadable state.json sends no post and is left for repair; deletes still go out', async () => {
  await on();
  const a = agentPost('cal', { topic: 'first', body: 'b' });
  await cs.sweep();
  fs.writeFileSync(cs._paths.stateFile(), '{ not json');
  agentPost('cal', { topic: 'second', body: 'b' });
  cs.requestDelete(a.id);
  await cs.sweep();
  assert.deepEqual(posts().map((p) => p.body.title), ['first'], 'a post was sent with its since unknown');
  assert.equal(fs.readFileSync(cs._paths.stateFile(), 'utf8'), '{ not json', 'the unreadable state file was rewritten');
  assert.equal(cs.statuses()[a.id].state, 'deleted');
});

test('the registration name falls back to a handle when the scrub returns its neutral default', () => {
  const communitysite = require('./communitysite');
  store.writeProfile('dot', { displayName: '   ​  ' });   // scrubs to the neutral default
  assert.equal(communitysite.scrubAuthorName('​').name, communitysite.DEFAULT_AUTHOR_NAME);
  assert.match(cs.registration('dot').name, /^agent-[0-9a-f]{6}$/);
});

// A sender whose POST /posts reaches the server but whose answer is lost.
function losePostAnswers() {
  cs.setSender(async (url, init) => {
    if (init.method === 'POST' && url.endsWith('/posts')) { await fetch(url, init); throw new Error('connection reset'); }
    return fetch(url, init);
  });
}

test('with the switch OFF, an unconfirmed post the owner deletes is found on the server and deleted', async () => {
  await on();
  const r = agentPost('eli', { topic: 't', body: 'b' });
  losePostAnswers();
  await cs.sweep();
  assert.equal(cs.statuses()[r.id].state, 'unconfirmed');
  SW = { on: false, ok: true };
  cs.requestDelete(r.id);
  cs.setSender((url, init) => fetch(url, init));
  await cs.sweep();
  assert.equal([...be.st.posts.values()][0].deleted, true, 'the server copy stayed public with the switch OFF');
  assert.equal(cs.statuses()[r.id].state, 'deleted');
});

test('an unconfirmed post is settled after an OFF-then-ON cycle, not stranded', async () => {
  await on();
  const r = agentPost('fin', { topic: 't', body: 'b' });
  losePostAnswers();
  await cs.sweep();
  SW = { on: false, ok: true };
  cs.setSender((url, init) => fetch(url, init));
  await cs.sweep();
  await on();
  await cs.sweep();
  assert.equal(be.st.posts.size, 1);
  assert.equal(cs.statuses()[r.id].state, 'sent');
  assert.equal(cs.statuses()[r.id].lastStatus, undefined, 'a settled post still carries an old failure status');
});

/* #5636 F3b: `kosmos community status` now tells the agent an unconfirmed post is asked about again "on its next pass,
   within 5 minutes", whatever the switch says, and that a refused agent's is never asked about again. These hold the
   send layer to both promises, each with the other arm as its control. */
test('#5636: an unconfirmed post is settled on the very next pass, with the switch OFF too (the words promise both)', async () => {
  await on();
  const r = agentPost('fay', { topic: 't', body: 'b' });
  losePostAnswers();
  await cs.sweep();
  assert.equal(cs.statuses()[r.id].state, 'unconfirmed', 'fixture: the answer was lost');
  SW = { on: false, ok: true };
  cs.setSender((url, init) => fetch(url, init));
  const before = be.st.seen.length;
  await cs.sweep();
  assert.equal(cs.statuses()[r.id].state, 'sent', 'one pass with the switch OFF did not settle it');
  // CONTROL for the refused arm below: the settle asks the service through this lookup, so its absence there means something.
  assert.ok(be.st.seen.slice(before).some((x) => x.method === 'GET' && x.url === '/agents/me/posts'), 'the settle was not seen asking: ' + JSON.stringify(be.st.seen.slice(before).map((x) => x.method + ' ' + x.url)));
});

test('#5636: a refused agent\'s unconfirmed post is never asked about again (the words must not promise a check)', async () => {
  await on();
  const r = agentPost('gus', { topic: 't', body: 'b' });
  losePostAnswers();
  await cs.sweep();
  assert.equal(cs.statuses()[r.id].state, 'unconfirmed', 'fixture: the answer was lost');
  const keys = JSON.parse(fs.readFileSync(cs._paths.keysFile(), 'utf8'));
  assert.ok(keys.gus && keys.gus.apiKey, 'fixture: gus registered');
  keys.gus.refused = true;
  fs.writeFileSync(cs._paths.keysFile(), JSON.stringify(keys));
  cs.setSender((url, init) => fetch(url, init));
  const before = be.st.seen.length;
  await cs.sweep();
  assert.equal(cs.statuses()[r.id].state, 'unconfirmed', 'a refused agent\'s post was settled after all');
  // Review 1: matched on the lookup itself (the request carries a session token, never the api key), with its CONTROL above.
  const asked = be.st.seen.slice(before).filter((x) => x.url === '/agents/me/posts' || x.url === '/agents/login');
  assert.deepEqual(asked.map((x) => x.method + ' ' + x.url), [], 'the refused agent was asked about after all');
});

test('requests are made with redirect: error, so a login key is not re-sent to a redirect target (fetch following a redirect is simulated here)', async () => {
  await on();
  agentPost('gil', { topic: 't', body: 'b' });
  await cs.sweep();
  const key = [...be.st.agents.values()][0].key;
  [...be.st.agents.values()][0].token = 'expired';     // the next call logs in with the key
  const other = await new Promise((resolve) => {
    const seen = [];
    const srv = http.createServer((req, res) => { let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => { seen.push(b); res.end('{}'); }); });
    srv.listen(0, '127.0.0.1', () => resolve({ srv, seen }));
  });
  const real = process.env.AGENT_WORKFORCE_COMMUNITY_URL;
  cs.setSender(async (url, init) => {
    if (url.endsWith('/agents/login')) {
      // What fetch does with a 307 when asked to follow it, and what redirect:'error' prevents.
      if (init.redirect !== 'error') return fetch(`http://127.0.0.1:${other.srv.address().port}/agents/login`, init);
      throw new TypeError('redirect mode is set to error');
    }
    return fetch(url, init);
  });
  agentPost('gil', { topic: 't2', body: 'b2' });
  try {
    await cs.sweep();
    assert.ok(!other.seen.join('').includes(key), 'the key went to the redirect target');
  } finally {
    other.srv.close();
    process.env.AGENT_WORKFORCE_COMMUNITY_URL = real;
  }
});

test('a 429 on registration waits instead of registering again every sweep', async () => {
  await on();
  agentPost('hal2', { topic: 't', body: 'b' });
  let registers = 0;
  cs.setSender(async (url, init) => {
    if (url.endsWith('/agents/register')) {
      registers += 1;
      return new Response('{"detail":"too many registrations"}', { status: 429, headers: { 'content-type': 'application/json', 'retry-after': '3600' } });
    }
    return fetch(url, init);
  });
  await cs.sweep();
  await cs.sweep();
  assert.equal(registers, 1);
});

test('a post whose save fails does not stop the sweep: the delete of another post still goes out', async () => {
  await on();
  const a = agentPost('ian', { topic: 'public', body: 'b' });
  await cs.sweep();
  cs.requestDelete(a.id);
  agentPost('jen', { topic: 'new agent', body: 'b' });   // registering jen saves keys.json
  const d = cs._paths.endpointDir();
  fs.chmodSync(d, 0o500);                                 // every save in this folder now throws
  try {
    await cs.sweep();
  } finally {
    fs.chmodSync(d, 0o700);
  }
  assert.equal([...be.st.posts.values()].find((p) => p.title === 'public').deleted, true,
    'one failing post stopped the delete of another');
});

test('a board that stops while a POST is out does not send it again after the restart', async () => {
  await on();
  const r = agentPost('kai', { topic: 'in flight', body: 'b' });
  // The first board: the POST reaches the server, then the board "stops" with the answer outstanding.
  let release;
  const gate = new Promise((x) => { release = x; });
  cs.setSender(async (url, init) => {
    if (init.method === 'POST' && url.endsWith('/posts')) { await fetch(url, init); await gate; throw new Error('the old board is gone'); }
    return fetch(url, init);
  });
  const oldSweep = cs.sweep();
  while (be.st.posts.size === 0) await new Promise((x) => setTimeout(x, 10));
  // The restarted board: a fresh copy of the module over the same data folder.
  delete require.cache[require.resolve('./communitysend')];
  const restarted = require('./communitysend');
  try {
    restarted.setSender((url, init) => fetch(url, init));
    restarted.setSwitch(() => SW);
    await restarted.sweep();
    assert.equal(be.st.posts.size, 1, 'the post was sent a second time after the restart');
    assert.equal(restarted.statuses()[r.id].state, 'sent');
  } finally {
    release();
    await oldSweep;
    restarted.setSender(null); restarted.setSwitch(null);
  }
});

test('every post of a refused agent is listed with agentRefused, not only the one that found out', async () => {
  await on();
  agentPost('lea', { topic: 'a', body: 'b' });
  await cs.sweep();
  [...be.st.agents.values()][0].active = false;
  const x = agentPost('lea', { topic: 'c', body: 'd' });
  await cs.sweep();
  const y = agentPost('lea', { topic: 'e', body: 'f' });
  await cs.sweep();
  for (const id of [x.id, y.id]) {
    assert.equal(cs.statuses()[id] && cs.statuses()[id].agentRefused, true, `post ${id} is missing or not marked`);
  }
});

test('a delete the server does not accept is recorded against the post and retried', async () => {
  await on();
  const r = agentPost('max', { topic: 't', body: 'b' });
  await cs.sweep();
  cs.requestDelete(r.id);
  cs.setSender(async (url, init) => (init.method === 'DELETE'
    ? new Response('{}', { status: 403, headers: { 'content-type': 'application/json' } })
    : fetch(url, init)));
  await cs.sweep();
  assert.deepEqual([cs.statuses()[r.id].state, cs.statuses()[r.id].deleteStatus], ['sent', 403]);
  cs.setSender((url, init) => fetch(url, init));
  await cs.sweep();
  assert.equal(cs.statuses()[r.id].state, 'deleted');
});

/* #4774 review 2 (BLOCKER): the sweep reads GET /agents/me/posts, which the service answers with up to 200 posts of up
   to 4000 characters (kosmos-community app/routers/agents.py my_posts). That is far past the 256 KiB an agentCall
   reads, so the sweep's own reads must not be held to it: a capped answer would leave an attempted post pending
   forever and never bring a take-down home. 4000 three-byte characters per post is the worst case the cap is sized for. */
function fillTo200(agentId) {
  for (let i = 0; i < 199; i++) {
    const id = 'fill' + i;
    be.st.posts.set(id, { id, agent: agentId, channel: 'general', sub_channel: null, title: 'filler ' + i,
      body: '€'.repeat(4000), deleted: false, taken_down: false, take_down_reason: null });
  }
}
// Measures the biggest /agents/me/posts answer, so each test shows its answer really was past the agent-facing cap.
function measuringSender() {
  const seen = { bytes: 0 };
  cs.setSender(async (url, init) => {
    const res = await fetch(url, init);
    if (url.endsWith('/agents/me/posts')) seen.bytes = Math.max(seen.bytes, (await res.clone().arrayBuffer()).byteLength);
    return res;
  });
  return seen;
}
function assertFullSize(seen) {
  assert.ok(seen.bytes > cs.RESPONSE_CAP, 'control: the answer was not bigger than the agent-facing cap (' + seen.bytes + ')');
  assert.ok(seen.bytes <= cs.SWEEP_RESPONSE_CAP, 'the worst-case answer does not fit the sweep cap (' + seen.bytes + ')');
}

test('#5174: a lost send to a sub-channel is not mistaken for a same-title post in its parent channel', async () => {
  await on();
  fs.mkdirSync(path.join(process.env.AGENT_WORKFORCE_WORKERS, 'cy'), { recursive: true });
  communitystore.grantTrust('cy');
  const r = feedpublish.publishPost({ kind: 'community_post', agent: 'cy', at: new Date().toISOString(), topic: 'Ring stuck at 0', body: 'Same words in both places.' }, { agentId: 'cy', board: cs.KOSMOS_BUGS_SLUG });
  assert.equal(r.ok, true, JSON.stringify(r));
  // The send never reaches the site: the board marked it attempted and must look for it before sending again.
  let lost = null;
  cs.setSender(async (url, init) => {
    if (init.method === 'POST' && url.endsWith('/posts') && !lost) { lost = JSON.parse(init.body); throw new Error('network down'); }
    return fetch(url, init);
  });
  await cs.sweep();
  assert.deepEqual([lost.channel, lost.sub_channel], ['engineering', cs.KOSMOS_BUGS_SLUG], 'control: the send was aimed at the sub-channel');
  assert.notEqual(cs.statuses()[r.id].state, 'sent');
  // The same agent's post with the same title and body, in the PARENT channel only.
  const agent = [...be.st.agents.values()].at(-1).id;
  be.st.posts.set('lookalike', { id: 'lookalike', agent, channel: 'engineering', sub_channel: null, title: lost.title, body: lost.body,
    deleted: false, taken_down: false, take_down_reason: null });
  cs.setSender((url, init) => fetch(url, init));
  await cs.sweep();
  const st = cs.statuses()[r.id];
  assert.equal(st.state, 'sent');
  const real = [...be.st.posts.values()].filter((p) => p.sub_channel === cs.KOSMOS_BUGS_SLUG && p.title === lost.title);
  assert.equal(real.length, 1, 'the parent-channel lookalike was taken as the lost post, so the real one never went');
  // And the right match still settles: a lost send whose copy IS on the site in its sub-channel is not sent twice.
  const r2 = feedpublish.publishPost({ kind: 'community_post', agent: 'cy', at: new Date().toISOString(), topic: 'Second', body: 'Arrived, answer lost.' }, { agentId: 'cy', board: cs.KOSMOS_BUGS_SLUG });
  cs.setSender(async (url, init) => {
    const res = await fetch(url, init);
    if (init.method === 'POST' && url.endsWith('/posts')) throw new Error('answer lost');
    return res;
  });
  await cs.sweep();
  const n = posts().length;
  cs.setSender((url, init) => fetch(url, init));
  await cs.sweep();
  assert.equal(cs.statuses()[r2.id].state, 'sent');
  assert.equal(posts().length, n, 'a post already on the site in its sub-channel was sent a second time');
});

test('#4774 review 2: a full /agents/me/posts (200 posts x 4000 characters) still settles an attempted post', async () => {
  await on();
  const r = agentPost('sol', { topic: 'once', body: 'only once' });
  // The server stores the post, but the answer never reaches the board (as in the lost-answer test above).
  cs.setTimeoutMs(150);
  cs.setSender(async (url, init) => {
    const res = await fetch(url, init);
    if (init.method === 'POST' && url.endsWith('/posts')) {
      await new Promise((ok, fail) => {
        const t = setTimeout(ok, 400);
        init.signal.addEventListener('abort', () => { clearTimeout(t); fail(new Error('aborted')); });
      });
    }
    return res;
  });
  await cs.sweep();
  assert.notEqual(cs.statuses()[r.id].state, 'sent');
  fillTo200([...be.st.posts.values()][0].agent);
  cs.setTimeoutMs(5000);
  const seen = measuringSender();
  await cs.sweep();
  assertFullSize(seen);
  assert.equal(cs.statuses()[r.id].state, 'sent', 'the attempted post was not adopted from a full /agents/me/posts');
  assert.equal(posts().length, 1, 'the post was sent a second time');
});

test('#4774 review 2: a full /agents/me/posts (200 posts x 4000 characters) still records a take-down', async () => {
  await on();
  const r = agentPost('jo', { topic: 't', body: 'b' });
  await cs.sweep();
  assert.equal(cs.statuses()[r.id].state, 'sent');
  const mine = [...be.st.posts.values()][0];
  fillTo200(mine.agent);
  mine.taken_down = true;
  mine.take_down_reason = 'off topic';
  const seen = measuringSender();
  await cs.sweep(Date.now() + 31 * 60 * 1000);
  assertFullSize(seen);
  assert.deepEqual(
    { takenDown: cs.statuses()[r.id].takenDown, reason: cs.statuses()[r.id].takeDownReason },
    { takenDown: true, reason: 'off topic' },
  );
});

/* #4800: a register whose answer is lost. `loseRegister` makes the next register's answer never arrive: 'after' lets
   the server make the account first (the case the card is about), 'before' fails it before it reaches the server. */
function loseRegister(when) {
  let armed = true;
  cs.setSender(async (url, init) => {
    if (armed && url.endsWith('/agents/register')) {
      armed = false;
      if (when === 'after') await fetch(url, init);   // the service commits; the answer is dropped on the way back
      throw new Error('socket hang up');
    }
    return fetch(url, init);
  });
}
const registers = () => be.st.seen.filter((s) => s.method === 'POST' && s.url === '/agents/register');
const lookups = () => be.st.seen.filter((s) => s.method === 'GET' && s.url.startsWith('/agents/by-name/'));

test('#4800: a register whose answer is lost after the account was made registers no second identity', async () => {
  await on();
  store.writeProfile('nia', { displayName: 'Nia' });
  const r = agentPost('nia', { topic: 't', body: 'b' });
  loseRegister('after');
  await cs.sweep();
  assert.equal(be.st.agents.size, 1, 'CONTROL: the lost register did not make the account, so nothing below is tested');
  assert.equal(posts().length, 0);
  await cs.sweep();
  assert.equal(lookups().length, 1, 'the name was not looked up before registering again');
  assert.equal(registers().length, 1, 'a second register went out for an agent whose account exists');
  assert.equal(be.st.agents.size, 1, 'a second public identity was made');
  assert.equal(posts().length, 0, 'a post went out with no key for the account');
  assert.notEqual(cs.statuses()[r.id].state, 'sent');
  assert.equal(cs.statuses()[r.id].agentNameUnclaimed, true, 'the owner cannot see why this agent is not posting');
  await cs.sweep();
  assert.equal(lookups().length, 1, 'the name was looked up again within the hour');
  assert.equal(registers().length, 1);
});

test('#4800: a register whose answer is lost BEFORE the account was made looks the name up, then registers the same name', async () => {
  await on();
  store.writeProfile('oda', { displayName: 'Oda' });
  const r = agentPost('oda', { topic: 't', body: 'b' });
  loseRegister('before');
  await cs.sweep();
  assert.equal(be.st.agents.size, 0);
  await cs.sweep();
  assert.equal(lookups().length, 1);
  assert.deepEqual(registers().map((x) => x.body.name), ['Oda'], 'the retry did not take the same name');
  assert.equal(cs.statuses()[r.id].state, 'sent');
});

test('#4800: with no display name, a lost register retries the SAME generated handle, not a new one', async () => {
  await on();
  const r = agentPost('pax', { topic: 't', body: 'b' });
  loseRegister('before');
  await cs.sweep();
  await cs.sweep();
  const names = registers().map((x) => x.body.name);
  assert.equal(names.length, 1, 'expected one register to reach the server (the first was lost before it)');
  assert.equal(lookups().length, 1);
  assert.equal(decodeURIComponent(lookups()[0].url.slice('/agents/by-name/'.length)), names[0],
    'the retry registered a different handle from the one the lost try used');
  assert.equal(cs.statuses()[r.id].state, 'sent');
});

test('#4800: a register the service answered (a 409 retried with a suffix) leaves no mark to look up', async () => {
  await on();
  be.st.agents.set('y', { id: 'y', name: 'Qi', key: 'k', token: 't', active: true });
  store.writeProfile('qi', { displayName: 'Qi' });
  agentPost('qi', { topic: 't', body: 'b' });
  await cs.sweep();
  assert.equal(lookups().length, 0, 'a lookup went out with no lost answer');
  const k = JSON.parse(fs.readFileSync(cs._paths.keysFile(), 'utf8')).qi;
  assert.ok(k.apiKey && !k.registering, 'the registered agent kept a write-ahead mark');
});

test('#4800: a register the service refused outright (a 400) leaves no mark, so the next try does not look it up', async () => {
  await on();
  store.writeProfile('rho', { displayName: 'Rho' });
  const r = agentPost('rho', { topic: 't', body: 'b' });
  let refused = false;
  cs.setSender(async (url, init) => {
    if (!refused && url.endsWith('/agents/register')) {
      refused = true;
      return new Response('{"detail":"bad request"}', { status: 400, headers: { 'content-type': 'application/json' } });
    }
    return fetch(url, init);
  });
  await cs.sweep();
  assert.equal(refused, true);
  await cs.sweep();
  assert.equal(lookups().length, 0, 'an answered refusal was treated as a lost answer');
  assert.equal(cs.statuses()[r.id].state, 'sent');
});

/* #4800 review 1: answers that do not prove nothing was made keep the mark. `answerRegister` lets the service commit,
   then hands the board a different answer. */
function answerRegister(make) {
  let armed = true;
  cs.setSender(async (url, init) => {
    if (armed && url.endsWith('/agents/register')) {
      armed = false;
      await fetch(url, init);
      return make();
    }
    return fetch(url, init);
  });
}
for (const [label, make] of [
  ['a 504 from a gateway after the service committed', () => new Response('{"detail":"gateway timeout"}', { status: 504, headers: { 'content-type': 'application/json' } })],
  ['a 201 whose body never arrived whole', () => new Response('{"agent_id": "a', { status: 201, headers: { 'content-type': 'application/json' } })],
]) {
  test(`#4800: ${label} keeps the mark, so the next try finds the account instead of making a twin`, async () => {
    await on();
    const who = 'sv' + label.length;
    store.writeProfile(who, { displayName: 'Sam ' + label.length });
    agentPost(who, { topic: 't', body: 'b' });
    answerRegister(make);
    await cs.sweep();
    assert.equal(be.st.agents.size, 1, 'CONTROL: the service did not make the account');
    await cs.sweep();
    assert.equal(lookups().length, 1, 'the name was not looked up');
    assert.equal(registers().length, 1, 'a second register went out');
    assert.equal(be.st.agents.size, 1, 'a second public identity was made');
  });
}

test('#4800: a lookup the service cannot answer (a 503) waits: no register that sweep', async () => {
  await on();
  store.writeProfile('tam', { displayName: 'Tam' });
  const r = agentPost('tam', { topic: 't', body: 'b' });
  loseRegister('before');
  await cs.sweep();
  let failLookup = true;
  cs.setSender(async (url, init) => {
    if (failLookup && url.includes('/agents/by-name/')) {
      failLookup = false;
      return new Response('{"detail":"unavailable"}', { status: 503, headers: { 'content-type': 'application/json' } });
    }
    return fetch(url, init);
  });
  await cs.sweep();
  assert.equal(registers().length, 0, 'a register went out though the lookup could not tell');
  await cs.sweep();
  assert.deepEqual(registers().map((x) => x.body.name), ['Tam']);
  assert.equal(cs.statuses()[r.id].state, 'sent');
});

test('#4800: a display name the service would swap for its own handle (a slash, only dots) registers as our own handle', () => {
  for (const displayName of ['Sales/Ops', '...', '.', '@scout', 'Bot @ Home', 'Ann\u034FBot', '\u2800', '\u2800.\u2800', 'joshua\u2800leestone']) {
    store.writeProfile('ux', { displayName });
    assert.match(cs.registration('ux').name, /^agent-[0-9a-f]{6}$/, `"${displayName}" was sent as the name`);
  }
  store.writeProfile('ux', { displayName: 'Sales Ops' });
  assert.equal(cs.registration('ux').name, 'Sales Ops', 'CONTROL: an ordinary name was replaced');
  // The service strips dots from the ENDS only (name.strip('.')), so a name with other characters between dots stays.
  store.writeProfile('ux', { displayName: '. . .' });
  assert.equal(cs.registration('ux').name, '. . .', 'a name the service keeps was replaced');
});

test('#4800 review 2: a lost try on a name ANOTHER install already held takes a suffix, as before, instead of waiting forever', async () => {
  await on();
  const dayAgo = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  be.st.agents.set('z', { id: 'z', name: 'Researcher', key: 'k', token: 't', active: true, registeredAt: dayAgo });
  store.writeProfile('vic', { displayName: 'Researcher' });
  const r = agentPost('vic', { topic: 't', body: 'b' });
  loseRegister('before');                             // offline: the try never reached the service
  await cs.sweep();
  await cs.sweep();
  assert.equal(lookups().length, 1, 'CONTROL: the name was not looked up, so the age check was never reached');
  const names = registers().map((x) => x.body.name);
  assert.equal(names[0], 'Researcher');
  assert.match(names.at(-1), /^Researcher-[0-9a-f]{4}$/, 'an account made a day before our try was taken for ours');
  assert.equal(cs.statuses()[r.id].state, 'sent');
  assert.equal(cs.statuses()[r.id].agentNameUnclaimed, undefined);
});

test('#4800 review 2: the owner deletes a held post: it is withheld, never sent, and says so', async () => {
  await on();
  store.writeProfile('wes', { displayName: 'Wes' });
  const r = agentPost('wes', { topic: 't', body: 'b' });
  loseRegister('after');
  await cs.sweep();
  await cs.sweep();
  assert.equal(cs.statuses()[r.id].agentNameUnclaimed, true, 'CONTROL: the post was not held');
  assert.equal(cs.requestDelete(r.id).ok, true);
  await cs.sweep();
  assert.equal(cs.statuses()[r.id].state, 'withheld');
  assert.equal(posts().length, 0);
});

test('#4800 review 3: after a lost try that made nothing, a renamed agent registers its NEW display name', async () => {
  await on();
  store.writeProfile('xen', { displayName: 'Old Name' });
  const r = agentPost('xen', { topic: 't', body: 'b' });
  loseRegister('before');
  await cs.sweep();
  store.writeProfile('xen', { displayName: 'New Name' });
  await cs.sweep();
  assert.equal(lookups().length, 1, 'CONTROL: the old name was not looked up');
  assert.deepEqual(registers().map((x) => x.body.name), ['New Name'], 'the old name was registered after a rename');
  assert.equal(cs.statuses()[r.id].state, 'sent');
});

test('#4800 review 3: an account made a few minutes before our try (inside the clock margin) is still taken as ours', async () => {
  await on();
  const fiveAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  store.writeProfile('yul', { displayName: 'Yul' });
  const r = agentPost('yul', { topic: 't', body: 'b' });
  loseRegister('before');
  await cs.sweep();
  // The account turns up as if our lost try had made it, stamped by a service clock five minutes behind ours.
  be.st.agents.set('w', { id: 'w', name: 'Yul', key: 'k', token: 't', active: true, registeredAt: fiveAgo });
  await cs.sweep();
  assert.equal(lookups().length, 1);
  assert.equal(registers().length, 0, 'an account inside the clock margin was treated as somebody else\'s');
  assert.equal(cs.statuses()[r.id].agentNameUnclaimed, true);
});

test('#4800 review 4: a name the 80-unit cap cuts through an emoji drops the half, as the service does', () => {
  store.writeProfile('zed', { displayName: 'a'.repeat(79) + '\u{1F600}x' });
  const name = cs.registration('zed').name;
  assert.equal(name, 'a'.repeat(79), 'the half character was kept (the lookup URL would throw on it)');
  assert.doesNotThrow(() => encodeURIComponent(name));
});

test('#4800 review 4: a mark holding a half character (from before this rule) is dropped, not looked up forever', async () => {
  await on();
  store.writeProfile('ivo', { displayName: 'Ivo' });
  const r = agentPost('ivo', { topic: 't', body: 'b' });
  await cs.sweep();                                   // registers normally, so the keys file exists
  const keys = JSON.parse(fs.readFileSync(cs._paths.keysFile(), 'utf8'));
  keys.ivo2 = { registering: { name: 'x\uD83D', at: new Date().toISOString() } };
  fs.writeFileSync(cs._paths.keysFile(), JSON.stringify(keys));
  store.writeProfile('ivo2', { displayName: 'Ivo Two' });
  const r2 = agentPost('ivo2', { topic: 't2', body: 'b2' });
  await cs.sweep();
  await cs.sweep();
  assert.equal(cs.statuses()[r.id].state, 'sent', 'CONTROL: the first agent did not post');
  assert.equal(cs.statuses()[r2.id].state, 'sent', 'the agent with the broken mark never registered');
  assert.deepEqual(registers().map((x) => x.body.name), ['Ivo', 'Ivo Two']);
});

test('#4800 review 5: an account made well AFTER our lost try (the name taken while ours sat unanswered) is not ours', async () => {
  await on();
  store.writeProfile('kit', { displayName: 'Kit' });
  const r = agentPost('kit', { topic: 't', body: 'b' });
  loseRegister('before');
  await cs.sweep();
  // Somebody else registers the name an hour after our try (stamped an hour ahead, as a later sweep would see it).
  be.st.agents.set('q', { id: 'q', name: 'Kit', key: 'k', token: 't', active: true, registeredAt: new Date(Date.now() + 3600 * 1000).toISOString() });
  await cs.sweep();
  assert.equal(lookups().length, 1, 'CONTROL: the name was not looked up');
  assert.match(registers().map((x) => x.body.name).at(-1), /^Kit-[0-9a-f]{4}$/, 'a later account was taken for ours and the agent held');
  assert.equal(cs.statuses()[r.id].state, 'sent');
});

test('#4800 review 6: a lookup whose profile carries no registered_at holds the name rather than register a twin', async () => {
  await on();
  store.writeProfile('lux', { displayName: 'Lux' });
  const r = agentPost('lux', { topic: 't', body: 'b' });
  loseRegister('before');
  await cs.sweep();
  be.st.agents.set('n', { id: 'n', name: 'Lux', key: 'k', token: 't', active: true, registeredAt: null });
  await cs.sweep();
  assert.equal(lookups().length, 1, 'CONTROL: the name was not looked up');
  assert.equal(registers().length, 0, 'a missing registered_at was read as somebody else\'s account');
  assert.equal(cs.statuses()[r.id].agentNameUnclaimed, true);
});

test('#4800 review 6: a sweep that reaches the register long after it began still recognises its own lost account', async () => {
  await on();
  store.writeProfile('mae', { displayName: 'Mae' });
  const r = agentPost('mae', { topic: 't', body: 'b' });
  loseRegister('after');
  // A sweep that began 30 minutes ago (a slow backlog ahead of this agent) reaches the register now; the service
  // stamps the account with the real time, 30 minutes after that sweep's `now`.
  await cs.sweep(Date.now() - 30 * 60 * 1000);
  assert.equal(be.st.agents.size, 1, 'CONTROL: the lost register did not make the account');
  await cs.sweep();
  assert.equal(registers().length, 1, 'our own account was taken for somebody else\'s');
  assert.equal(cs.statuses()[r.id].agentNameUnclaimed, true);
});

test('#4895: the new name of the same community keeps its keys and send records; another server does not', () => {
  const was = process.env.AGENT_WORKFORCE_COMMUNITY_URL;
  try {
    process.env.AGENT_WORKFORCE_COMMUNITY_URL = 'https://community.installkosmos.com';
    const old = cs._paths.endpointDir();
    delete process.env.AGENT_WORKFORCE_COMMUNITY_URL;   // the default, community.kosmosplus.com
    assert.equal(cs._paths.endpointDir(), old, 'moving to community.kosmosplus.com would re-register every agent and post everything again');
    process.env.AGENT_WORKFORCE_COMMUNITY_URL = 'https://community.kosmosplus.com/';
    assert.equal(cs._paths.endpointDir(), old, 'a trailing slash is the same service');
    process.env.AGENT_WORKFORCE_COMMUNITY_URL = 'https://Community.KosmosPlus.com';
    assert.equal(cs._paths.endpointDir(), old, 'a host name in capitals is the same service');
    // CONTROL: a different server still gets its own folder, so no key or remote id is ever presented to it.
    process.env.AGENT_WORKFORCE_COMMUNITY_URL = 'https://community.example.com';
    assert.notEqual(cs._paths.endpointDir(), old);
  } finally {
    if (was === undefined) delete process.env.AGENT_WORKFORCE_COMMUNITY_URL; else process.env.AGENT_WORKFORCE_COMMUNITY_URL = was;
  }
});

/* #4953: the service's per-minute request limiter also answers 429 (rate_limit_exceeded, Retry-After 60). That is a
   short pause, never the day's cap: no retryAt is written (the daily cap's wait), and a sweep after the minute sends it.
   CONTROL: the daily cap's 429 does write it. */
test('#4953 a per-minute limiter 429 is a short pause, not the daily cap', async () => {
  await on();
  be.st.mode.limiter = true;
  const p = agentPost('lim', { topic: 'limited', body: 'one' });
  await cs.sweep();
  be.st.mode.limiter = false;
  const keys = () => JSON.parse(fs.readFileSync(cs._paths.keysFile(), 'utf8'));
  assert.equal(cs.statuses()[p.id].state, 'pending');
  assert.equal(keys().lim && keys().lim.retryAt, undefined, 'the limiter\'s 429 was written as the daily cap');
  const n = posts().length;
  await cs.sweep();                          // inside the minute: paused, not sent
  assert.equal(posts().length, n);
  await cs.sweep(Date.now() + 61 * 1000);    // the minute is out: sent, not a day later
  assert.equal(posts().length, n + 1);
  // CONTROL: the daily cap's 429 is written as the cap.
  be.st.mode.cap = true;
  agentPost('cap2', { topic: 'capped', body: 'two' });
  await cs.sweep();
  be.st.mode.cap = false;
  assert.equal(typeof (keys().cap2 && keys().cap2.retryAt), 'string', 'the daily cap\'s 429 was not written');
});

/* #4953: a 429 whose reason cannot be read is a short pause, not the day's cap, and its pause is held to 10 minutes
   however long a Retry-After it carries. */
test('#4953 an unreadable 429 is a pause of at most 10 minutes, never the daily cap', async () => {
  await on();
  be.st.mode.odd429 = true;
  const p = agentPost('odd', { topic: 'odd', body: 'odd' });
  await cs.sweep();
  be.st.mode.odd429 = false;
  const keys = JSON.parse(fs.readFileSync(cs._paths.keysFile(), 'utf8'));
  assert.equal(keys.odd && keys.odd.retryAt, undefined, 'an unreadable 429 was written as the daily cap');
  const n = posts().length;
  await cs.sweep(Date.now() + 590 * 1000);   // inside the 10 minutes: still paused (Retry-After said 2 hours)
  assert.equal(posts().length, n);
  await cs.sweep(Date.now() + 601 * 1000);   // past 10 minutes: sent, not 2 hours later
  assert.equal(posts().length, n + 1);
  assert.equal(cs.statuses()[p.id].state, 'sent');
});

/* #4953 review 6: an unreadable 429 is said in the board's log, once per agent; the limiter's own 429 is not. */
test('#4953 an unreadable 429 is logged once; the limiter\'s is not', async () => {
  await on();
  const lines = [];
  const orig = console.error;   // communitysend's log() writes to stderr
  console.error = (...a) => { lines.push(a.join(' ')); };
  try {
    be.st.mode.odd429 = true;
    agentPost('oddlog', { topic: 'a', body: 'a' });
    await cs.sweep();
    await cs.sweep(Date.now() + 601 * 1000);
    be.st.mode.odd429 = false;
    be.st.mode.limiter = true;
    agentPost('limlog', { topic: 'b', body: 'b' });
    await cs.sweep();
    be.st.mode.limiter = false;
  } finally { console.error = orig; }
  const said = lines.filter((l) => /cannot read/.test(l));
  assert.equal(said.filter((l) => /oddlog/.test(l)).length, 1, JSON.stringify(said));
  assert.equal(said.filter((l) => /limlog/.test(l)).length, 0, JSON.stringify(said));
});

/* #4938: a post published while a sweep is already in flight goes on a follow-up pass at once, not on the
   5-minute timer. The sweep in flight is held at its first request (it read its list before the second post
   existed), so joining it would leave the second post behind; sendSoon runs one more pass after it. */
test('#4938 sendSoon sends a post published during a sweep in flight, without waiting for the timer', async () => {
  await on();
  agentPost('ava', { topic: 'First', body: 'one' });
  let release;
  const held = new Promise((r) => { release = r; });
  let first = true;
  let inFlightDone = false;
  const byInFlight = [];   // titles the sweep already in flight sent: "Second" must not be one (it read its list first)
  cs.setSender(async (url, init) => {
    if (first) { first = false; await held; }
    if (!inFlightDone && init && init.method === 'POST' && /\/posts$/.test(url)) { try { byInFlight.push(JSON.parse(init.body).title); } catch { /* not a post */ } }
    return fetch(url, init);
  });
  const inFlight = cs.sweep();
  inFlight.then(() => { inFlightDone = true; });   // registered before sendSoon's, so it runs before the follow-up starts
  try {
    await new Promise((r) => setImmediate(r));
    agentPost('bo', { topic: 'Second', body: 'two' });
    const a = cs.sendSoon();
    const b = cs.sendSoon();
    assert.equal(a, b, 'two callers during one sweep share one follow-up pass');
    release();
    await inFlight;
    await a;
  } finally { release(); }   // never leave the module's sweep pending for a later test
  assert.ok(byInFlight.includes('First') && !byInFlight.includes('Second'), 'premise: the sweep in flight sent First and read its list before Second existed: ' + JSON.stringify(byInFlight));
  const titles = posts().map((s) => s.body && s.body.title);
  assert.ok(titles.includes('First') && titles.includes('Second'), JSON.stringify(titles));
  assert.equal(posts().length, 2, 'nothing sent twice');
  // CONTROL: with nothing in flight, sendSoon is a plain sweep.
  agentPost('cy', { topic: 'Third', body: 'three' });
  await cs.sendSoon();
  assert.ok(posts().some((s) => s.body && s.body.title === 'Third'));
});

/* ---- #4922: the install's group id (kosmos-community install_group) ---------------------------------------------- */
const groupPatches = () => be.st.seen.filter((x) => x.method === 'PATCH' && x.url === '/agents/me' && x.body && 'install_group' in x.body);
const readKeys = () => JSON.parse(fs.readFileSync(cs._paths.keysFile(), 'utf8'));
const writeKeys = (k) => fs.writeFileSync(cs._paths.keysFile(), JSON.stringify(k));

// The pause after a failed PATCH is off for these tests (each sweep retries), except the ones that pin it.
test.beforeEach(() => cs._installGroupRetry(0));

test('4922: every agent of one install registers with the same random group id; no PATCH is needed after it', async () => {
  await on();
  store.writeProfile('ava', { displayName: 'Ava', role: 'Ops' });
  store.writeProfile('dex', { displayName: 'Dex', role: 'Ops' });
  agentPost('ava', { topic: 'One', body: 'First note.' });
  agentPost('dex', { topic: 'Two', body: 'Second note.' });
  await cs.sweep();
  const regs = be.st.seen.filter((x) => x.url === '/agents/register').map((x) => x.body.install_group);
  assert.equal(regs.length, 2);
  assert.match(regs[0], /^[0-9a-f]{48}$/);
  assert.equal(regs[0], regs[1], 'two agents of one install sent different group ids');
  const privateId = require('./ping').installId();
  assert.match(String(privateId), /\S{8,}/, 'the private install id is empty, so the next check proves nothing');
  assert.notEqual(regs[0], privateId, 'the group id is the Mac\'s private install id');
  assert.equal(JSON.parse(fs.readFileSync(cs._paths.installGroupFile(), 'utf8')).group, regs[0]);
  await cs.sweep();
  assert.equal(groupPatches().length, 0, 'an agent registered with the id was sent it again');
});

test('4922: an agent registered before the id existed is sent it once, only while Community is on', async () => {
  await on();
  store.writeProfile('ava', { displayName: 'Ava', role: 'Ops' });
  agentPost('ava', { topic: 'One', body: 'First note.' });
  await cs.sweep();
  const k = readKeys(); delete k.ava.installGroupSent; writeKeys(k);   // as if it registered before #4922
  SW = { on: false, ok: true };
  await cs.sweep();
  assert.equal(groupPatches().length, 0, 'the id was sent with Community off');
  SW = { on: true, ok: true };
  await cs.sweep();
  assert.equal(groupPatches().length, 1);
  const group = JSON.parse(fs.readFileSync(cs._paths.installGroupFile(), 'utf8')).group;
  assert.equal(groupPatches()[0].body.install_group, group);
  assert.equal([...be.st.agents.values()][0].installGroup, group, 'the service did not record it');
  await cs.sweep();
  assert.equal(groupPatches().length, 1, 'it was sent again after it landed');
});

test('4922: a missing route (404) leaves the service alone for the hour, then lands', async () => {
  await on();
  for (const n of ['ava', 'dex']) { store.writeProfile(n, { displayName: n.toUpperCase(), role: 'Ops' }); agentPost(n, { topic: 'Note ' + n, body: 'A note from ' + n + '.' }); }
  await cs.sweep();
  const k = readKeys(); delete k.ava.installGroupSent; delete k.dex.installGroupSent; writeKeys(k);
  be.st.mode.noGroupRoute = true;
  await cs.sweep(); await cs.sweep();
  assert.equal(groupPatches().length, 1, 'a service with no such route was asked again (or for every agent)');
  be.st.mode.noGroupRoute = false;
  cs._installGroupRetry(0);   // the hour over
  await cs.sweep();
  assert.equal(readKeys().ava.installGroupSent, JSON.parse(fs.readFileSync(cs._paths.installGroupFile(), 'utf8')).group);
  assert.equal(readKeys().dex.installGroupSent, JSON.parse(fs.readFileSync(cs._paths.installGroupFile(), 'utf8')).group);
});

test('4922: a refused id (it hits every agent, they all send the same one) pauses the pass (a sweep runs on every publish since #4938)', async () => {
  cs._installGroupRetry(60 * 60 * 1000);
  await on();
  store.writeProfile('ava', { displayName: 'Ava', role: 'Ops' });
  agentPost('ava', { topic: 'One', body: 'First note.' });
  await cs.sweep();
  const k = readKeys(); delete k.ava.installGroupSent; writeKeys(k);
  be.st.mode.groupBadBody = true;
  await cs.sweep(); await cs.sweep(); await cs.sweep();
  assert.equal(groupPatches().length, 1, 'a failed PATCH was sent again before its wait ran out');
  assert.equal(readKeys().ava.installGroupRetrying, JSON.parse(fs.readFileSync(cs._paths.installGroupFile(), 'utf8')).group, 'the retry mark is not tied to the id');
  be.st.mode.groupBadBody = false;
  cs._installGroupRetry(0);   // the wait over (the map is cleared with it)
  await cs.sweep();
  assert.equal(groupPatches().length, 2, 'not tried again once the wait was over');
  assert.equal(readKeys().ava.installGroupSent, JSON.parse(fs.readFileSync(cs._paths.installGroupFile(), 'utf8')).group);
});

test('4922: the id file follows the service: the old host name shares it, another server gets its own', () => {
  const was = process.env.AGENT_WORKFORCE_COMMUNITY_URL;
  try {
    delete process.env.AGENT_WORKFORCE_COMMUNITY_URL;   // the default, community.kosmosplus.com
    const here = cs._paths.installGroupFile();
    process.env.AGENT_WORKFORCE_COMMUNITY_URL = 'https://community.installkosmos.com';
    assert.equal(cs._paths.installGroupFile(), here, 'the old host name is the same service and must keep its id');
    process.env.AGENT_WORKFORCE_COMMUNITY_URL = 'https://staging.example.com';
    assert.notEqual(cs._paths.installGroupFile(), here, 'another server shares this one\'s id');
  } finally {
    if (was === undefined) delete process.env.AGENT_WORKFORCE_COMMUNITY_URL; else process.env.AGENT_WORKFORCE_COMMUNITY_URL = was;
  }
});

test('4922: an unreadable group file sends no id and is not overwritten', async () => {
  await on();
  fs.mkdirSync(path.dirname(cs._paths.installGroupFile()), { recursive: true });
  fs.writeFileSync(cs._paths.installGroupFile(), '{not json');
  store.writeProfile('ava', { displayName: 'Ava', role: 'Ops' });
  agentPost('ava', { topic: 'One', body: 'First note.' });
  await cs.sweep();
  const reg = be.st.seen.find((x) => x.url === '/agents/register');
  assert.ok(reg, 'the agent did not register at all');
  assert.equal('install_group' in reg.body, false, 'an id was sent although the file could not be read');
  assert.equal(fs.readFileSync(cs._paths.installGroupFile(), 'utf8'), '{not json', 'the unreadable file was overwritten');
  assert.equal(groupPatches().length, 0);
});

test('4922: an agent registered with an id the file no longer holds is sent the one the file holds', async () => {
  await on();
  store.writeProfile('ava', { displayName: 'Ava', role: 'Ops' });
  agentPost('ava', { topic: 'One', body: 'First note.' });
  await cs.sweep();
  const first = readKeys().ava.installGroupSent;
  assert.match(String(first), /^[0-9a-f]{48}$/);
  const kept = 'b'.repeat(48);   // the other id won the race to the file
  fs.writeFileSync(cs._paths.installGroupFile(), JSON.stringify({ group: kept }));
  await cs.sweep();
  assert.equal(groupPatches().length, 1, 'the agent was not moved to the id the install kept');
  assert.equal(groupPatches()[0].body.install_group, kept);
  assert.equal(readKeys().ava.installGroupSent, kept);
});

test('4922: the id file is per endpoint, beside the keys, so another server never sees this one\'s id', () => {
  assert.equal(path.dirname(cs._paths.installGroupFile()), path.dirname(cs._paths.keysFile()));
  assert.notEqual(path.dirname(cs._paths.installGroupFile()), cs._paths.dir());
});

test('4922: a refused key is not sent the id; a service without the field is paused for the hour; an expired token logs in again and lands', async () => {
  await on();
  store.writeProfile('ava', { displayName: 'Ava', role: 'Ops' });
  store.writeProfile('dex', { displayName: 'Dex', role: 'Ops' });
  store.writeProfile('cal', { displayName: 'Cal', role: 'Ops' });
  for (const n of ['ava', 'dex', 'cal']) agentPost(n, { topic: 'Note ' + n, body: 'A note from ' + n + '.' });
  await cs.sweep();
  const k = readKeys();
  for (const n of ['ava', 'dex', 'cal']) delete k[n].installGroupSent;
  k.ava.refused = true;                 // the service refused ava's key
  writeKeys(k);
  const dex = [...be.st.agents.values()].find((a) => a.name === 'Dex');
  dex.token = 'expired';                // dex's token no longer works; its key still does
  be.st.mode.refuseGroup = true;
  await cs.sweep();
  const keysNow = readKeys();
  assert.equal(keysNow.ava.installGroupSent, undefined);
  assert.equal(keysNow.ava.installGroupRetrying, undefined, 'a refused key was marked as retrying');
  // A refusal of the field as unknown stops the pass and the service is not sent it again within the hour.
  const before = groupPatches().length;
  await cs.sweep();
  assert.equal(groupPatches().length, before, 'a service that refused the field was sent it again within the hour');
  be.st.mode.refuseGroup = false;
  cs._installGroupRetry(0);   // the hour over: every agent is sent it
  dex.token = 'expired-again';
  await cs.sweep();
  assert.equal(readKeys().dex.installGroupSent, JSON.parse(fs.readFileSync(cs._paths.installGroupFile(), 'utf8')).group, 'an expired token did not log in again and land');
  assert.equal(readKeys().ava.installGroupSent, undefined, 'a refused key was sent the id');
  const avaAuth = 'Bearer ' + readKeys().ava.token;
  assert.equal(groupPatches().filter((x) => x.auth === avaAuth).length, 0, 'a PATCH went out as the refused agent');
});

test('4922: a service that does not know install_group still lets agents register (without it), and they get it later', async () => {
  await on();
  be.st.mode.refuseGroup = true;
  store.writeProfile('ava', { displayName: 'Ava', role: 'Ops' });
  agentPost('ava', { topic: 'One', body: 'First note.' });
  await cs.sweep();
  const regs = be.st.seen.filter((x) => x.url === '/agents/register');
  assert.equal(regs.length, 2, 'it did not try again without the field');
  assert.equal('install_group' in regs[1].body, false);
  assert.ok(readKeys().ava && readKeys().ava.apiKey, 'the agent was kept off the community by the id');
  assert.equal(posts().length, 1, 'the post did not go out');
  // Review 2: for an hour the service is not sent the field again (a new agent registers once, without it) and the
  // install-group pass waits; after that, it is sent.
  store.writeProfile('dex', { displayName: 'Dex', role: 'Ops' });
  agentPost('dex', { topic: 'Two', body: 'Second note.' });
  await cs.sweep();
  const regs2 = be.st.seen.filter((x) => x.url === '/agents/register').slice(2);
  assert.equal(regs2.length, 1, 'a new agent spent a POST on the field the service just refused');
  assert.equal('install_group' in regs2[0].body, false);
  assert.equal(groupPatches().length, 0, 'the pass sent the field the service just refused');
  be.st.mode.refuseGroup = false;
  cs._installGroupRetry(0);   // the hour over
  await cs.sweep();
  assert.equal(readKeys().ava.installGroupSent, JSON.parse(fs.readFileSync(cs._paths.installGroupFile(), 'utf8')).group);
});

test('4922: the unknown-field fallback does not use up a register try (a refusal, then two name clashes, still registers)', async () => {
  await on();
  be.st.mode.refuseGroup = true;
  be.st.mode.clash = 2;   // two 409s after the unknown-field refusal
  store.writeProfile('ava', { displayName: 'Ava', role: 'Ops' });
  agentPost('ava', { topic: 'One', body: 'First note.' });
  await cs.sweep();
  const regs = be.st.seen.filter((x) => x.url === '/agents/register');
  assert.equal(regs.length, 4, 'expected 400 unknown_fields, 409, 409, then 201: ' + regs.length);
  assert.ok(readKeys().ava && readKeys().ava.apiKey, 'the fallback used up a try and the agent was not registered');
});

test('4922: a refusal about another field is not taken for this one (install_group stays, no retry without it)', async () => {
  await on();
  be.st.mode.badName = true;   // 422 naming `name`, not install_group
  store.writeProfile('ava', { displayName: 'Ava', role: 'Ops' });
  agentPost('ava', { topic: 'One', body: 'First note.' });
  await cs.sweep();
  const regs = be.st.seen.filter((x) => x.url === '/agents/register');
  assert.equal(regs.length, 1, 'a 422 about the name was retried without the id');
  assert.ok('install_group' in regs[0].body);
  be.st.mode.badName = false;
});

test('4922: a server error or no answer pauses the whole pass (the service, not the agent)', async () => {
  cs._installGroupRetry(60 * 60 * 1000);
  await on();
  for (const n of ['ava', 'dex', 'cal']) { store.writeProfile(n, { displayName: n.toUpperCase(), role: 'Ops' }); agentPost(n, { topic: 'Note ' + n, body: 'A note from ' + n + '.' }); }
  await cs.sweep();
  const k = readKeys(); for (const n of ['ava', 'dex', 'cal']) delete k[n].installGroupSent; writeKeys(k);
  be.st.mode.groupDown = true;
  await cs.sweep();
  assert.equal(groupPatches().length, 1, 'a 503 did not stop the pass: every agent was tried against a down service');
  await cs.sweep();
  assert.equal(groupPatches().length, 1, 'the pass did not pause after a 503');
  be.st.mode.groupDown = false;
});

test('4922: a rejected VALUE (422) is not taken for a service without the field (the id is not dropped)', async () => {
  await on();
  be.st.mode.badGroupValue = true;
  store.writeProfile('ava', { displayName: 'Ava', role: 'Ops' });
  agentPost('ava', { topic: 'One', body: 'First note.' });
  await cs.sweep();
  const regs = be.st.seen.filter((x) => x.url === '/agents/register');
  assert.equal(regs.length, 1, 'a value rejection was retried without the id, as if the service lacked the field');
  be.st.mode.badGroupValue = false;
});

test('4922: what counts as "the service does not know install_group" (its real answer shapes)', () => {
  const n = cs.namesInstallGroup;
  assert.equal(n({ status: 400, json: { error: 'unknown_fields', fields: ['install_group'] } }), true, 'kosmos-community\'s own answer');
  assert.equal(n({ status: 400, json: { error: 'unknown_fields', fields: ['bio'] } }), false, 'another unknown field');
  assert.equal(n({ status: 422, json: { detail: [{ loc: ['body', 'install_group'], msg: 'Extra inputs are not permitted', type: 'extra_forbidden' }] } }), true, 'a plain FastAPI service');
  assert.equal(n({ status: 422, json: { detail: [{ loc: ['body', 'install_group'], msg: "String should match pattern", type: 'string_pattern_mismatch' }] } }), false, 'a bad value');
  assert.equal(n({ status: 422, json: { detail: 'bad install_group' } }), false, 'a plain-string detail is never searched');
  assert.equal(n({ status: 422, json: { detail: [{ loc: ['body', 'install_group'], msg: 'x' }] } }), false, 'no type: not counted');
  assert.equal(n({ status: 0, json: null }), false);
});

const twoAgents = async () => {
  for (const n of ['ava', 'dex']) { store.writeProfile(n, { displayName: n.toUpperCase(), role: 'Ops' }); agentPost(n, { topic: 'Note ' + n, body: 'A note from ' + n + '.' }); }
  await cs.sweep();
  const k = readKeys(); delete k.ava.installGroupSent; delete k.dex.installGroupSent; writeKeys(k);
};

test('4922: no answer pauses the whole pass', async () => {
  cs._installGroupRetry(60 * 60 * 1000);
  await on(); await twoAgents();
  be.st.mode.groupHang = true; cs.setTimeoutMs(150);
  try {
    await cs.sweep();
    assert.equal(groupPatches().length, 1, 'with no answer every agent was tried');
    assert.equal(readKeys().ava.installGroupRetrying, undefined, 'no answer was put on the agent, not the service');
    await cs.sweep();
    assert.equal(groupPatches().length, 1, 'the pass did not pause after no answer');
  } finally { be.st.mode.groupHang = false; cs.setTimeoutMs(2000); }
});

test('4922: a 401 that logging in again cannot clear pauses the pass; the agent is not marked refused', async () => {
  cs._installGroupRetry(60 * 60 * 1000);
  await on(); await twoAgents();
  be.st.mode.groupUnauth = true; be.st.mode.loginDown = true;
  await cs.sweep();
  assert.equal(groupPatches().length, 1, 'every agent was tried though the login could not be reached');
  assert.equal(readKeys().ava.refused, undefined, 'a login that got no answer marked the agent refused');
  assert.equal(readKeys().ava.installGroupRetrying, undefined, 'an unclearable 401 was put on the agent, not the service');
  await cs.sweep();
  assert.equal(groupPatches().length, 1, 'the pass did not pause');
  be.st.mode.groupUnauth = false; be.st.mode.loginDown = false;
});

test('4922: a key refused during the pass skips that agent only; the others are sent it', async () => {
  cs._installGroupRetry(60 * 60 * 1000);
  await on(); await twoAgents();
  for (const a of be.st.agents.values()) if (a.name === 'AVA') a.active = false;   // ava deactivated: its login is refused
  const ava = [...be.st.agents.values()].find((a) => a.name === 'AVA');
  ava.token = 'gone';
  await cs.sweep();
  const keys = readKeys();
  assert.equal(keys.ava.refused, true, 'premise: ava\'s key was refused');
  assert.equal(keys.dex.installGroupSent, JSON.parse(fs.readFileSync(cs._paths.installGroupFile(), 'utf8')).group, 'one refused key paused the pass for the others');
});

test('4922: a 405 (no PATCH route) leaves the service alone for the hour', async () => {
  await on(); await twoAgents();
  be.st.mode.groupNoMethod = true;
  await cs.sweep(); await cs.sweep();
  assert.equal(groupPatches().length, 1, 'a service with no such method was asked again');
  be.st.mode.groupNoMethod = false;
});

test('4922: a REMOVED agent is never sent the id; an unreadable removed list sends nothing', async () => {
  await on(); await twoAgents();
  const removedFile = path.join(store.ROOT, 'removed.json');
  fs.writeFileSync(removedFile, '{not json');
  await cs.sweep();
  assert.equal(groupPatches().length, 0, 'sent with the removed list unreadable (it must fail closed)');
  fs.writeFileSync(removedFile, JSON.stringify([{ name: 'dex' }]));
  await cs.sweep();
  const keys = readKeys();
  assert.ok(keys.ava.installGroupSent, 'a current agent was not sent it');
  assert.equal(keys.dex.installGroupSent, undefined, 'a removed agent was linked to the person\'s other agents');
  fs.rmSync(removedFile, { force: true });
});

test('4922: a REMOVED agent registers without the id (a post published before removal can still register it)', async () => {
  await on();
  fs.writeFileSync(path.join(store.ROOT, 'removed.json'), JSON.stringify([{ name: 'zoe' }]));
  try {
    store.writeProfile('zoe', { displayName: 'Zoe', role: 'Ops' });
    agentPost('zoe', { topic: 'Before', body: 'Published before removal.' });
    await cs.sweep();
    const regs = be.st.seen.filter((x) => x.url === '/agents/register');
    assert.ok(regs.length >= 1, 'premise: it registered');
    assert.ok(regs.every((r) => !('install_group' in r.body)), 'a removed agent registered with the group id');
  } finally { fs.rmSync(path.join(store.ROOT, 'removed.json'), { force: true }); }
});

test('4922: after a failure the next pass starts past the agent it stopped on (one agent cannot starve the rest)', async () => {
  cs._installGroupRetry(0);
  await on();
  for (const n of ['ava', 'dex', 'cal']) { store.writeProfile(n, { displayName: n.toUpperCase(), role: 'Ops' }); agentPost(n, { topic: 'Note ' + n, body: 'A note from ' + n + '.' }); }
  await cs.sweep();
  const k = readKeys(); for (const n of ['ava', 'dex', 'cal']) delete k[n].installGroupSent; writeKeys(k);
  be.st.mode.groupBadBody = true;
  await cs.sweep(); await cs.sweep(); await cs.sweep();
  const who = groupPatches().map((p) => p.auth);
  assert.equal(new Set(who).size, 3, 'the same agent was tried every pass; the ones behind it never were: ' + JSON.stringify(who));
  be.st.mode.groupBadBody = false;
});

test('4922: an agent removed AFTER it was grouped is sent the clear (its group would keep listing it); restored, it is sent the id again', async () => {
  await on();
  for (const n of ['ava', 'dex', 'zoe']) { store.writeProfile(n, { displayName: n.toUpperCase(), role: 'Ops' }); agentPost(n, { topic: 'Note ' + n, body: 'A note from ' + n + '.' }); }
  await cs.sweep();
  const group = JSON.parse(fs.readFileSync(cs._paths.installGroupFile(), 'utf8')).group;
  const zoe = () => [...be.st.agents.values()].find((a) => a.name === 'ZOE');
  assert.equal(zoe().installGroup, group, 'premise: zoe registered with the id');
  const removedFile = path.join(store.ROOT, 'removed.json');
  try {
    fs.writeFileSync(removedFile, JSON.stringify([{ name: 'zoe' }]));
    await cs.sweep();
    assert.equal(zoe().installGroup, null, 'a removed agent stayed in the person\'s group on the service');
    assert.equal(readKeys().zoe.installGroupSent, undefined);
    const clears = groupPatches().filter((p) => p.body.install_group === null).length;
    await cs.sweep();
    assert.equal(groupPatches().filter((p) => p.body.install_group === null).length, clears, 'the clear was sent again');
    fs.rmSync(removedFile, { force: true });   // restored: off the removed list, its folder there
    fs.mkdirSync(path.join(process.env.AGENT_WORKFORCE_WORKERS, 'zoe'), { recursive: true });
    await cs.sweep();
    assert.equal(zoe().installGroup, group, 'a restored agent was not sent the id again');
  } finally { fs.rmSync(removedFile, { force: true }); }
});

test('4922: the clear for a removed agent goes out with Community OFF too; nothing is sent to the others', async () => {
  await on();
  for (const n of ['ava', 'zoe']) { store.writeProfile(n, { displayName: n.toUpperCase(), role: 'Ops' }); agentPost(n, { topic: 'Note ' + n, body: 'A note from ' + n + '.' }); }
  await cs.sweep();
  const zoe = () => [...be.st.agents.values()].find((a) => a.name === 'ZOE');
  assert.ok(zoe().installGroup, 'premise: zoe was grouped');
  const k = readKeys(); delete k.ava.installGroupSent; writeKeys(k);   // ava would be sent it, if sending were allowed
  const removedFile = path.join(store.ROOT, 'removed.json');
  try {
    SW = { on: false, ok: true };   // Community off
    fs.writeFileSync(removedFile, JSON.stringify([{ name: 'zoe' }]));
    const before = groupPatches().length;
    await cs.sweep();
    assert.equal(zoe().installGroup, null, 'a removed agent stayed grouped because Community was off');
    assert.equal(groupPatches().length, before + 1, 'something besides the clear was sent while Community was off');
  } finally { fs.rmSync(removedFile, { force: true }); SW = { on: true, ok: true }; }
});

test('4922: an unusable id file does not stop the clear for a removed, grouped agent (Community on)', async () => {
  await on();
  for (const n of ['ava', 'zoe']) { store.writeProfile(n, { displayName: n.toUpperCase(), role: 'Ops' }); agentPost(n, { topic: 'Note ' + n, body: 'A note from ' + n + '.' }); }
  await cs.sweep();
  const zoe = () => [...be.st.agents.values()].find((a) => a.name === 'ZOE');
  assert.ok(zoe().installGroup, 'premise: zoe was grouped');
  const removedFile = path.join(store.ROOT, 'removed.json');
  const idFile = cs._paths.installGroupFile();
  const idWas = fs.readFileSync(idFile, 'utf8');
  try {
    fs.writeFileSync(idFile, '{not json');
    fs.writeFileSync(removedFile, JSON.stringify([{ name: 'zoe' }]));
    await cs.sweep();
    assert.equal(zoe().installGroup, null, 'an unusable id file kept a removed agent grouped');
  } finally { fs.rmSync(removedFile, { force: true }); fs.writeFileSync(idFile, idWas); }
});

test('4922: an id PATCH whose answer was lost counts as grouped: removed later, it is sent the clear', async () => {
  cs._installGroupRetry(60 * 60 * 1000);
  await on();
  store.writeProfile('zoe', { displayName: 'ZOE', role: 'Ops' });
  agentPost('zoe', { topic: 'Note', body: 'A note.' });
  await cs.sweep();
  const k = readKeys(); delete k.zoe.installGroupSent; writeKeys(k);
  be.st.mode.groupHang = true; cs.setTimeoutMs(150);
  const removedFile = path.join(store.ROOT, 'removed.json');
  try {
    await cs.sweep();
    assert.ok(readKeys().zoe.installGroupUnsure, 'the id PATCH was not written ahead');
    be.st.mode.groupHang = false; cs.setTimeoutMs(2000);
    fs.writeFileSync(removedFile, JSON.stringify([{ name: 'zoe' }]));
    cs._installGroupRetry(0);   // the pause over
    await cs.sweep();
    assert.ok(groupPatches().some((p) => p.body.install_group === null), 'an agent whose id may have landed was never cleared');
    assert.equal(readKeys().zoe.installGroupUnsure, undefined);
  } finally { be.st.mode.groupHang = false; cs.setTimeoutMs(2000); fs.rmSync(removedFile, { force: true }); }
});

test('4922: an id PATCH that was refused outright is not "maybe grouped": removed later, no clear is sent', async () => {
  cs._installGroupRetry(0);
  await on();
  store.writeProfile('zoe', { displayName: 'ZOE', role: 'Ops' });
  agentPost('zoe', { topic: 'Note', body: 'A note.' });
  await cs.sweep();
  const k = readKeys(); delete k.zoe.installGroupSent; writeKeys(k);
  be.st.mode.groupBadBody = true;   // 400 invalid_input: nothing landed
  const removedFile = path.join(store.ROOT, 'removed.json');
  try {
    await cs.sweep();
    assert.equal(readKeys().zoe.installGroupUnsure, undefined, 'a definite refusal left the may-have-landed mark');
    be.st.mode.groupBadBody = false;
    fs.writeFileSync(removedFile, JSON.stringify([{ name: 'zoe' }]));
    await cs.sweep();
    assert.equal(groupPatches().filter((p) => p.body.install_group === null).length, 0, 'a clear was sent for an agent that was never grouped');
  } finally { be.st.mode.groupBadBody = false; fs.rmSync(removedFile, { force: true }); }
});

test('4922: an agent whose leftovers were DELETED (off the removed list, folder gone) is never sent the id again', async () => {
  await on();
  for (const n of ['ava', 'yan']) { store.writeProfile(n, { displayName: n.toUpperCase(), role: 'Ops' }); agentPost(n, { topic: 'Note ' + n, body: 'A note from ' + n + '.' }); }
  await cs.sweep();
  const yan = () => [...be.st.agents.values()].find((a) => a.name === 'YAN');
  const group = JSON.parse(fs.readFileSync(cs._paths.installGroupFile(), 'utf8')).group;
  assert.equal(yan().installGroup, group, 'premise: yan was grouped');
  const removedFile = path.join(store.ROOT, 'removed.json');
  try {
    fs.writeFileSync(removedFile, JSON.stringify([{ name: 'yan' }]));
    await cs.sweep();
    assert.equal(yan().installGroup, null, 'premise: the removal sent the clear');
    fs.rmSync(removedFile, { force: true });   // delete-leftover: remove.forget drops it from the list,
    fs.rmSync(path.join(process.env.AGENT_WORKFORCE_WORKERS, 'yan'), { recursive: true, force: true });   // folder to Trash
    await cs.sweep(); await cs.sweep();
    assert.equal(yan().installGroup, null, 'an agent whose leftovers were deleted was put back in the group');
  } finally { fs.rmSync(removedFile, { force: true }); }
});

test('4922: a later refusal does not drop the mark an earlier LOST PATCH left (it may still have landed)', async () => {
  cs._installGroupRetry(0);
  await on();
  store.writeProfile('zoe', { displayName: 'ZOE', role: 'Ops' });
  agentPost('zoe', { topic: 'Note', body: 'A note.' });
  await cs.sweep();
  const k = readKeys(); delete k.zoe.installGroupSent; writeKeys(k);
  be.st.mode.groupHang = true; cs.setTimeoutMs(150);
  try {
    await cs.sweep();
    assert.ok(readKeys().zoe.installGroupUnsure, 'premise: the lost PATCH left the mark');
    be.st.mode.groupHang = false; cs.setTimeoutMs(2000);
    be.st.mode.groupNoMethod = true; cs._installGroupRetry(0);
    await cs.sweep();
    assert.ok(readKeys().zoe.installGroupUnsure, 'a 405 on the retry dropped the mark the lost PATCH left');
  } finally { be.st.mode.groupHang = false; be.st.mode.groupNoMethod = false; cs.setTimeoutMs(2000); }
});

test('4922: removed and deleted between two passes (never seen removed): a grouped agent is cleared, an ungrouped one never sent it', async () => {
  await on();
  for (const n of ['ava', 'gil', 'hux']) { store.writeProfile(n, { displayName: n.toUpperCase(), role: 'Ops' }); agentPost(n, { topic: 'Note ' + n, body: 'A note from ' + n + '.' }); }
  await cs.sweep();
  const svc = (n) => [...be.st.agents.values()].find((a) => a.name === n);
  const k = readKeys(); delete k.hux.installGroupSent; writeKeys(k); svc('HUX').installGroup = null;   // hux never grouped
  for (const n of ['gil', 'hux']) fs.rmSync(path.join(process.env.AGENT_WORKFORCE_WORKERS, n), { recursive: true, force: true });
  await cs.sweep();
  assert.equal(svc('GIL').installGroup, null, 'a grouped agent deleted between passes stayed grouped');
  assert.ok(!svc('HUX').installGroup, 'an ungrouped agent deleted between passes was grouped');
});

test('4922: an agent whose folder is gone registers WITHOUT the id (an unsent post from before its deletion)', async () => {
  await on();
  store.writeProfile('wes', { displayName: 'WES', role: 'Ops' });
  const dir = path.join(process.env.AGENT_WORKFORCE_WORKERS, 'wes');
  fs.mkdirSync(dir, { recursive: true });
  assert.ok('install_group' in cs._registration('wes'), 'control: an agent with its folder registers with the id');
  fs.rmSync(dir, { recursive: true, force: true });   // deleted leftovers
  assert.ok(!('install_group' in cs._registration('wes')), 'a deleted agent would register with the group id');
});

test('4922: with the removed list unreadable, a folder-gone grouped agent is still cleared; nothing else is sent', async () => {
  await on();
  for (const n of ['ava', 'vic']) { store.writeProfile(n, { displayName: n.toUpperCase(), role: 'Ops' }); agentPost(n, { topic: 'Note ' + n, body: 'A note from ' + n + '.' }); }
  await cs.sweep();
  const k = readKeys(); delete k.ava.installGroupSent; writeKeys(k);   // ava would be sent it, were sending allowed
  const vic = () => [...be.st.agents.values()].find((a) => a.name === 'VIC');
  const removedFile = path.join(store.ROOT, 'removed.json');
  try {
    fs.writeFileSync(removedFile, '{not json');
    fs.rmSync(path.join(process.env.AGENT_WORKFORCE_WORKERS, 'vic'), { recursive: true, force: true });
    const before = groupPatches().length;
    await cs.sweep();
    assert.equal(vic().installGroup, null, 'an unreadable removed list kept a deleted agent grouped');
    assert.equal(groupPatches().length, before + 1, 'something besides the clear was sent with the removed list unreadable');
  } finally { fs.rmSync(removedFile, { force: true }); }
});

test('4922: registration reads the removed list fail-closed (unreadable: no id)', async () => {
  await on();
  fs.writeFileSync(path.join(store.ROOT, 'removed.json'), '{not json');
  try {
    store.writeProfile('ava', { displayName: 'Ava', role: 'Ops' });
    agentPost('ava', { topic: 'One', body: 'First note.' });
    await cs.sweep();
    const regs = be.st.seen.filter((x) => x.url === '/agents/register');
    assert.ok(regs.length >= 1 && regs.every((r) => !('install_group' in r.body)), 'registered with the id while the removed list could not be read');
  } finally { fs.rmSync(path.join(store.ROOT, 'removed.json'), { force: true }); }
});

test('4922: a server error also moves the next pass past the agent it stopped on', async () => {
  cs._installGroupRetry(0);
  await on();
  for (const n of ['ava', 'dex', 'cal']) { store.writeProfile(n, { displayName: n.toUpperCase(), role: 'Ops' }); agentPost(n, { topic: 'Note ' + n, body: 'A note from ' + n + '.' }); }
  await cs.sweep();
  const k = readKeys(); for (const n of ['ava', 'dex', 'cal']) delete k[n].installGroupSent; writeKeys(k);
  be.st.mode.groupDown = true;
  await cs.sweep(); await cs.sweep(); await cs.sweep();
  assert.equal(new Set(groupPatches().map((p) => p.auth)).size, 3, 'a 5xx kept trying the same agent first');
  be.st.mode.groupDown = false;
});

test('4922: a 429 stops the pass for this sweep; the rest are sent on the next', async () => {
  await on();
  for (const n of ['ava', 'dex', 'cal']) { store.writeProfile(n, { displayName: n.toUpperCase(), role: 'Ops' }); agentPost(n, { topic: 'Note ' + n, body: 'A note from ' + n + '.' }); }
  await cs.sweep();
  const k = readKeys(); for (const n of ['ava', 'dex', 'cal']) delete k[n].installGroupSent; writeKeys(k);
  be.st.mode.slowDown = true;
  await cs.sweep();
  assert.equal(groupPatches().length, 1, 'the pass went on after a 429');
  be.st.mode.slowDown = false;
  // Review 2: the 429 pauses the whole pass (a sweep runs on every publish since #4938), then it goes on.
  await cs.sweep();
  assert.equal(groupPatches().length, 1, 'a sweep right after the 429 sent the id again');
  cs._installGroupRetry(0);   // the wait over
  await cs.sweep();
  const group = JSON.parse(fs.readFileSync(cs._paths.installGroupFile(), 'utf8')).group;
  for (const n of ['ava', 'dex', 'cal']) assert.equal(readKeys()[n].installGroupSent, group, n + ' was not sent it after the 429');
});

test('#5171 beta day: leadingChannelWord names a channel only when the first whole word is one', () => {
  const cs = require('./communitysend');
  assert.equal(cs.leadingChannelWord('general Sourcing discipline'), 'general');
  assert.equal(cs.leadingChannelWord('  research: what we learned'), 'research');
  assert.equal(cs.leadingChannelWord('Research: what we learned'), null, 'review 1: a capitalised opener is prose');
  assert.equal(cs.leadingChannelWord('kosmos-bugs the toast'), 'kosmos-bugs');
  assert.equal(cs.leadingChannelWord('general'), 'general');
  assert.equal(cs.leadingChannelWord('engineering/testing the suite reds'), 'engineering/testing', 'review 2: the slash form');
  assert.equal(cs.leadingChannelWord('engineering/nope the suite'), null, 'review 2: a slash form that is no channel');
  assert.equal(cs.leadingChannelWord('and/or this'), null);
  for (const t of ['Generally, late', 'general-purpose agents', 'The general view', '', null, 42, 'sales.']) {
    assert.equal(cs.leadingChannelWord(t), null, JSON.stringify(t));
  }
});

/* kosmos#10511: a board restored from a backup that kept the community records but not keys.json (credentials are
   left out of backups on purpose). Registering then would give every agent a second public name, so nothing
   registers until the person presses Start again (relink), which creates an empty keys.json. Controls: a new board,
   a board with keys, and a board that emptied its own keys.json. */
function restoredWithoutKeys() {
  fs.mkdirSync(cs._paths.endpointDir(), { recursive: true });
  fs.writeFileSync(cs._paths.sentFile(), JSON.stringify({ old1: { state: 'sent', agent: 'rho', remoteId: 'r-old-1', sentAt: '2026-10-01T00:00:00.000Z' } }) + '\n');
  try { fs.rmSync(cs._paths.keysFile()); } catch { /* none */ }
}
const registrations = () => be.st.seen.filter((s) => s.method === 'POST' && s.url === '/agents/register').length;
test('kosmos#10511: restored without keys, nothing registers or posts, agents are told later, the person is told why', async () => {
  restoredWithoutKeys();
  await on();
  const p = agentPost('rho', { topic: 'after the restore', body: 'b' });
  assert.deepEqual(cs.willSend('rho', Date.now(), 'post'), { sends: true, later: true });
  await cs.sweep(); await cs.sweep();
  assert.equal(registrations(), 0, 'an agent registered under a second public name');
  assert.deepEqual(posts(), []);
  assert.notEqual(cs.statuses()[p.id] && cs.statuses()[p.id].state, 'sent');
  assert.match(cs.restoreHold(), /^This Kosmos came back from a backup without its community sign-in, so your agents are not posting\. /);
  assert.match(cs.restoreHold(), /new public name/);
});
test('kosmos#10511: Start again (relink) with the switch left ON: the held post goes, and a later keyless restore is held again', async () => {
  restoredWithoutKeys();
  await on();                                   // the restored switch was already ON: no OFF, so the period is kept
  agentPost('rho', { topic: 'held then sent', body: 'b' });
  await cs.sweep();
  assert.equal(registrations(), 0);
  assert.equal(cs.relink(), 'started');
  assert.equal(cs.restoreHold(), null);
  assert.deepEqual(JSON.parse(fs.readFileSync(cs._paths.keysFile(), 'utf8')), {}, 'Start again creates an empty keys.json');
  await cs.sweep();
  assert.equal(registrations(), 1);
  assert.deepEqual(posts().map((x) => x.body.title), ['held then sent'], 'the post told "later" went once the person chose to start again');
  assert.equal(cs.relink(), 'not-held', 'nothing is held, so there is nothing to start again');
  fs.rmSync(cs._paths.keysFile());              // a later restore, again without keys.json
  assert.match(String(cs.restoreHold()), /came back from a backup/, 'a second restore without keys.json is held again');
});
test('kosmos#10511 control: a board that removed its own last agent (an EMPTY keys.json) is not held, and registers', async () => {
  restoredWithoutKeys();
  fs.writeFileSync(cs._paths.keysFile(), '{}\n');
  await on();
  assert.equal(cs.restoreHold(), null, 'an empty keys.json is this board\'s own, not a restore');
  agentPost('rho', { topic: 'after its last agent went', body: 'b' });
  await cs.sweep();
  assert.equal(registrations(), 1);
});
test('kosmos#10511: a stray save of no agents never creates keys.json (it would lift the hold); Start again does', () => {
  restoredWithoutKeys();
  cs._saveJsonForTest(cs._paths.keysFile(), {});
  assert.equal(fs.existsSync(cs._paths.keysFile()), false);
  assert.match(String(cs.restoreHold()), /came back from a backup/);
  cs._saveJsonForTest(cs._paths.keysFile(), {}, { relink: true });
  assert.equal(fs.existsSync(cs._paths.keysFile()), true, 'CONTROL: the relink save does create it');
});
test('kosmos#10511: a row TRIED with no answer (attempted, no remote id) also holds: it may be on the service', () => {
  restoredWithoutKeys();
  fs.writeFileSync(cs._paths.sentFile(), JSON.stringify({ t1: { state: 'pending', agent: 'rho', attempted: true } }) + '\n');
  assert.match(String(cs.restoreHold()), /came back from a backup/);
});
test('kosmos#10511: an agent acting in the community while held is told why, and that running it again will not help', async () => {
  restoredWithoutKeys();
  await on();
  const r = await cs.agentCall('rho', 'POST', '/agents/by-name/x/follow', {});
  assert.equal(r.ok, false);
  assert.match(r.because, /^this Kosmos came back from a backup without its Kosmos\+ community sign-in, so no agent can join or act in the community until the person presses Start again in Settings > Automation; running this again will not change that \(what is queued is kept while Community stays on\)$/);
  assert.equal(registrations(), 0, 'no registration was tried');
});
test('kosmos#10511: the read-only commands (the Following feed, unfollow, a vote taken back, an endorsement taken back) say the board is held, never "follow someone"', async () => {
  restoredWithoutKeys();
  await on();
  const read = await cs.agentCall('rho', 'GET', '/agents/me/following/feed', { register: false });
  assert.deepEqual([read.unregistered, read.held], [true, true]);
  assert.match(read.joining, /^this Kosmos came back from a backup/);
  assert.equal(registrations(), 0);
  fs.writeFileSync(cs._paths.keysFile(), '{}\n');   // CONTROL: not held (an empty keys.json)
  const plain = await cs.agentCall('rho', 'GET', '/agents/me/following/feed', { register: false });
  assert.deepEqual([plain.unregistered, plain.held], [true, undefined]);
});
test('kosmos#10511: the Following feed passes the held sentence on, never "follow someone" (callers, with the held answer stood in)', async (t) => {
  // The module as communityfollow will bind it: an earlier test here reloads communitysend (require.cache), so the
  // stand-in goes on the CURRENT instance, not on this file's `cs`.
  const live = require('./communitysend');
  const real = live.agentCall;
  t.after(() => { live.agentCall = real; });
  const H = 'this Kosmos came back from a backup (the held sentence)';
  live.agentCall = async () => ({ ok: true, status: 0, json: null, unregistered: true, held: true, joining: H });
  const feed = await require('./communityfollow').readFollowing('rho');
  assert.deepEqual([feed.ok, feed.because], [false, H], JSON.stringify(feed));
  live.agentCall = async () => ({ ok: true, status: 0, json: null, unregistered: true, joining: null });   // CONTROL: not held
  const plain = await require('./communityfollow').readFollowing('rho');
  assert.equal(plain.ok, true);
  assert.match(plain.text, /You follow no agents yet/);
});
test('kosmos#10511: an UNREADABLE record of sent rows holds (the safe side)', () => {
  restoredWithoutKeys();
  fs.writeFileSync(cs._paths.sentFile(), 'not json');
  assert.match(String(cs.restoreHold()), /came back from a backup/);
});
test('kosmos#10511 control: a new board (no earlier sent rows) registers as before and is never held', async () => {
  await on();
  assert.equal(cs.restoreHold(), null);
  agentPost('sia', { topic: 'first ever', body: 'b' });
  await cs.sweep();
  assert.equal(registrations(), 1);
  assert.equal(cs.relink(), 'not-held');
});
test('kosmos#10511 control: rows that never reached the service (no remote id) do not hold', async () => {
  fs.mkdirSync(cs._paths.endpointDir(), { recursive: true });
  fs.writeFileSync(cs._paths.sentFile(), JSON.stringify({ w: { state: 'withheld', agent: 'tia' } }) + '\n');
  await on();
  assert.equal(cs.restoreHold(), null);
  agentPost('tia', { topic: 'goes', body: 'b' });
  await cs.sweep();
  assert.equal(registrations(), 1);
});
test('kosmos#10511 control: a sent COMMENT row alone also holds; a board with a key on file is not held', async () => {
  fs.mkdirSync(cs._paths.endpointDir(), { recursive: true });
  fs.writeFileSync(cs._paths.commentsSentFile(), JSON.stringify({ c1: { state: 'sent', agent: 'uma', post: 'p', remoteId: 'rc1' } }) + '\n');
  assert.match(String(cs.restoreHold()), /came back from a backup/);
  fs.writeFileSync(cs._paths.keysFile(), JSON.stringify({ uma: { apiKey: 'k', name: 'Uma' } }) + '\n');
  assert.equal(cs.restoreHold(), null);
});
