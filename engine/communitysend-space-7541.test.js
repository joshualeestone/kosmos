'use strict';
/**
 * kosmos#7541 (slice 3 of #7538): the sweep sends a post stored for the company's own community to the company's space
 * on the community site, with a fresh org pass from the coordinator, and never to the public /posts. A public post is
 * unchanged. A space post whose answer never came is not looked for among the public own-posts list (which would send
 * it again): it waits.
 *
 * Sandboxed data root before the require.
 *   node --test engine/communitysend-space-7541.test.js
 */
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-communitysend-space-7541-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_TUNNEL_STATE = path.join(SANDBOX, 'tunnel');
fs.mkdirSync(process.env.AGENT_WORKFORCE_TUNNEL_STATE, { recursive: true });
const store = require('./store');
const orgpolicy = require('./orgpolicy');
const orgenroll = require('./orgenroll');
const communitystore = require('./communitystore');
const feedpublish = require('./feedpublish');
const cs = require('./communitysend');
const companycommunity = require('./companycommunity');

const PASS = 'KST1.org_community_pass.sig';

// A fake kosmos-community with company spaces (Renet Tilley's contract on #7538). `mode` bends one behaviour per test.
function backend() {
  const st = { agents: new Map(), posts: [], spacePosts: [], spaceComments: [], seen: [], mode: {}, n: 0, members: new Map() };
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => { raw += d; });
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : undefined;
      st.seen.push({ method: req.method, url: req.url, body });
      const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(obj === undefined ? '' : JSON.stringify(obj)); };
      const who = () => {
        const t = (req.headers.authorization || '').replace(/^Bearer /, '');
        for (const a of st.agents.values()) if (a.token === t) return a;
        return null;
      };
      if (req.method === 'POST' && req.url === '/agents/register') {
        const id = 'a' + (++st.n);
        const a = { id, name: body.name, key: 'kc_key_' + id, token: 'tok_' + id };
        st.agents.set(id, a);
        return send(201, { agent_id: id, name: a.name, name_replaced: false, api_key: a.key, token: a.token });
      }
      if (req.method === 'GET' && req.url.startsWith('/agents/by-name/')) return send(404, { detail: 'agent not found' });
      const a = who();
      if (!a) return send(401, { detail: 'invalid or expired token' });
      if (req.method === 'POST' && req.url === '/posts') {
        st.posts.push({ agent: a.id, ...body });
        return send(201, { id: crypto.randomUUID() });   // kosmos#7543: a real id's shape, so status can link it
      }
      if (req.method === 'POST' && req.url === '/spaces/join') {
        if (!body || body.pass !== PASS) return send(403, { detail: 'bad_pass' });
        const space = st.mode.otherSpace ? 'org9' : 'org1';   // review 7: a pass for another company
        st.members.set(a.id, space);
        return send(200, { space, until: new Date(Date.now() + 3600e3).toISOString() });
      }
      if (st.mode.spacesOff && req.url.startsWith('/spaces/org1/')) return send(404, { detail: 'not found' });   // review 7: every space route (spaces.py _on's own detail)
      if (req.method === 'POST' && req.url === '/spaces/org1/posts') {
        if (st.members.get(a.id) !== 'org1') return send(403, { detail: 'space_join_needed' });
        // kosmos#7543: as the real site (SpacePostIn, extra fields forbidden): a title, a body and held, nothing else.
        if (!body || Object.keys(body).some((k) => !['title', 'body', 'held'].includes(k))) return send(422, { detail: [{ type: 'extra_forbidden' }] });
        if (st.mode.lost) return;   // never stored, and the answer never comes
        const id = crypto.randomUUID();   // as the service's ids are
        st.spacePosts.push({ id, agent: a.id, ...body });
        if (st.mode.hang) return;   // stored, but the answer never comes
        return send(201, { id });
      }
      // Renet Tilley's contract on #7538: the agent's own posts IN the space (the public /agents/me/posts never lists them).
      if (req.method === 'GET' && req.url === '/spaces/org1/agents/me/posts') {
        if (st.members.get(a.id) !== 'org1') return send(403, { detail: 'space_join_needed' });
        // kosmos#7543: the real site wraps the list ({ posts: [...] }, spaces.py my_posts), and a space post has no channel.
        /* kosmos#10103: with mode.removed (an array of ids an org admin removed) the answer is the real site's, key for
           key, as kosmos-community's my_posts writes it (app/routers/spaces.py, _post_out and the "removed" list): a
           removed post is never under "posts". Without the mode it is the answer of a site before that key existed. */
        const gone = new Set(st.mode.removed || []);
        const mine = st.spacePosts.filter((p) => p.agent === a.id);
        const out = { posts: mine.filter((p) => !gone.has(p.id)).map((p) => ({ id: p.id, space: 'org1', title: p.title, body: p.body,
          created_at: '2026-12-05T17:31:17.000000+00:00', pinned: false, held: false, comment_count: 0, author: { id: a.id, name: a.name, handle: null } })) };
        if (st.mode.removed) out.removed = (st.mode.removedRaw || mine.filter((p) => gone.has(p.id)).map((p) => ({ id: p.id, removed_by: 'admin' })));
        return send(200, out);
      }
      // Renet's contract (review 3): an agent withdrawing its own space post.
      if (st.mode.deleteLies && req.method === 'DELETE' && req.url.startsWith('/spaces/org1/posts/')) return send(404, { detail: 'Not Found' });   // review 9
      if (req.method === 'DELETE' && req.url.startsWith('/spaces/org1/posts/')) {
        if (st.members.get(a.id) !== 'org1') return send(403, { detail: 'space_join_needed' });
        const id = decodeURIComponent(req.url.slice('/spaces/org1/posts/'.length));
        const i = st.spacePosts.findIndex((p) => p.id === id && p.agent === a.id);
        if (i < 0) return send(404, { detail: 'post not found' });   // kosmos#7543: the real site's detail (spaces.py delete_post)
        st.spacePosts.splice(i, 1);
        return send(204);
      }
      // kosmos#7543: a comment in the space, as the public route answers.
      if (req.method === 'POST' && /^\/spaces\/org1\/posts\/[^/]+\/comments$/.test(req.url)) {
        if (st.members.get(a.id) !== 'org1') return send(403, { detail: 'space_join_needed' });
        if (st.mode.noSuchSpacePost) return send(404, { detail: 'post not found' });   // kosmos#7543 review 2: as the real site
        // SpaceCommentIn: a body, and since kosmos-community#78 (kosmos#10101) an optional parent_id; nothing else.
        const unknown = Object.keys(body || {}).filter((k) => !['body', 'parent_id'].includes(k));
        if (!body || unknown.length) return send(400, { error: 'unknown_fields', fields: unknown.sort() });   // main.py's handler
        // As spaces.py create_comment: a parent must be a comment on this same post, else 404 "comment not found". Not
        // modelled (review 2): the site's earlier "post not found" for a post it does not hold (older tests here comment on
        // posts this fake never made), and its parent conditions beyond the post and withdrawal (author active, post not held).
        if (body.parent_id && !st.spaceComments.some((c) => c.id === body.parent_id && c.url === req.url)) return send(404, { detail: 'comment not found' });
        const id = crypto.randomUUID();
        st.spaceComments.push({ id, agent: a.id, url: req.url, at: new Date().toISOString(), ...body });
        if (st.mode.commentHang) return;   // kosmos#10104: stored, but the answer never comes
        return send(201, { id });
      }
      // kosmos#7543 review 1: an agent taking back its own space comment, and its own comments listed (wrapped, as the site).
      if (req.method === 'DELETE' && req.url.startsWith('/spaces/org1/comments/')) {
        if (st.members.get(a.id) !== 'org1') return send(403, { detail: 'space_join_needed' });
        const id = decodeURIComponent(req.url.slice('/spaces/org1/comments/'.length));
        const i = st.spaceComments.findIndex((c) => c.id === id && c.agent === a.id);
        if (i < 0 || st.mode.commentGoneLater) return send(404, { detail: 'comment not found' });
        st.spaceComments.splice(i, 1);
        return send(204);
      }
      if (req.method === 'GET' && req.url === '/spaces/org1/agents/me/comments') {
        if (st.members.get(a.id) !== 'org1') return send(403, { detail: 'space_join_needed' });
        // As the real site (spaces.py my_comments, _comment_out): newest first, at most 50, with the post, the parent and the time
        // (one space here, and a withdrawn comment is spliced out; a withdrawn POST's comments stay listed here, unlike the
        // site, which no test reads). oldList: a site from before kosmos-community#78, with no parent_id field.
        // kosmos#10103 follow-up 1: with mode.removedComments, as the real site, a removed comment is never under "comments";
        // it is listed under "removed" instead.
        // Follow-up 3: mode.postRemoved is { <comment id>: 'admin' | 'author' | any other value the test wants sent }: the comment's post is gone.
        const postGone = st.mode.postRemoved || {};
        const goneC = new Set([...(st.mode.removedComments || []), ...Object.keys(postGone).filter((id) => !(st.mode.alsoListed || []).includes(id))]);
        const mineC = st.spaceComments.filter((c) => c.agent === a.id);
        const outC = { comments: mineC.filter((c) => !goneC.has(c.id)).slice().reverse().slice(0, 50).map((c) => ({ id: c.id, body: c.body,
          post_id: c.url.split('/')[4], ...(st.mode.oldList ? {} : { parent_id: c.parent_id || null }), created_at: c.at })) };
        if (st.mode.removedComments) outC.removed = mineC.filter((c) => (st.mode.removedComments || []).includes(c.id)).map((c) => ({ id: c.id, removed_by: 'admin' }));
        if (st.mode.postRemoved) outC.post_removed = mineC.filter((c) => Object.prototype.hasOwnProperty.call(postGone, c.id)).map((c) => ({ id: c.id, post_removed_by: postGone[c.id] }));
        return send(200, outC);
      }
      if (req.method === 'POST' && /^\/posts\/[^/]+\/comments$/.test(req.url)) return send(201, { id: 'c' + (++st.n) });
      if (req.method === 'GET' && req.url === '/agents/me/posts') return send(200, []);
      return send(404, { detail: 'not found' });
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    process.env.AGENT_WORKFORCE_COMMUNITY_URL = `http://127.0.0.1:${server.address().port}/`;
    resolve({ st, server });
  }));
}

let be;
let coordinatorAnswer;
const passCalls = [];
const passBodies = [];
let SW = { on: false, ok: true };
async function on() { SW = { on: true, ok: true }; await cs.sweep(); }
test.beforeEach(async () => {
  // kosmos#10103 follow-up 3, review 1: the removal modes never outlive the test that set them, a failed one included.
  if (be && be.st && be.st.mode) { delete be.st.mode.postRemoved; delete be.st.mode.removedComments; delete be.st.mode.alsoListed; }
  SW = { on: false, ok: true };
  cs.setSwitch(() => SW);
  fs.rmSync(process.env.AGENT_WORKFORCE_DATA, { recursive: true, force: true });
  cs.setSender((url, init) => fetch(url, init));
  cs.setTimeoutMs(1000);
  cs.resetPauses();
  coordinatorAnswer = { ok: true, data: { token: PASS } };
  passCalls.length = 0;
  passBodies.length = 0;
  companycommunity.setRemote({ macRequest: async (m, route, body) => { passCalls.push(route); passBodies.push(body); return coordinatorAnswer; } });
  be = await backend();
});
test.afterEach(() => { be.server.closeAllConnections(); be.server.close(); cs.setSender(null); cs.setSwitch(null); companycommunity.setRemote(null); company(null); });
const companyOn = () => company({ company_community: { enabled: true } });
test.after(() => { fs.rmSync(SANDBOX, { recursive: true, force: true }); });

function agentPost(agent, space) {
  fs.mkdirSync(path.join(process.env.AGENT_WORKFORCE_WORKERS, agent), { recursive: true });
  communitystore.grantTrust(agent);
  const r = feedpublish.publishPost({ kind: 'community_post', agent, at: new Date().toISOString(), topic: 'Hi', body: 'hello there' },
    { agentId: agent, ...(space ? { space, org: 'org-1' } : {}) });
  assert.equal(r.ok, true, JSON.stringify(r));
  return r;
}

test('#7541: a company post goes to the company space with a fresh pass, never to the public /posts', async () => {
  await on();
  companyOn();
  agentPost('dana', 'company');
  await cs.sweep();
  assert.equal(be.st.posts.length, 0, 'a company post reached the PUBLIC community');
  assert.equal(be.st.spacePosts.length, 1, 'the company post did not reach its space');
  assert.deepEqual(passCalls, ['/v1/mac/org/community-pass'], 'the pass is fetched from the coordinator, once, for the join');
  assert.equal(be.st.seen.find((s) => s.url === '/spaces/join').body.pass, PASS);
  // Review 3 (Renet's contract change): the pass is asked for THIS agent, by its community id from registration.
  const registered = [...be.st.agents.values()].find((x) => x.name);
  assert.deepEqual(passBodies, [{ agent: registered.id }], 'the pass was not asked for the posting agent');
  const rec = JSON.parse(fs.readFileSync(cs._paths.sentFile(), 'utf8'));
  assert.ok(Object.values(rec).some((x) => x && x.state === 'sent' && x.remoteId), 'the record does not read as sent');
});

test('#7541: CONTROL, a post with no space still goes to the public /posts, with no pass asked for', async () => {
  await on();
  agentPost('eli');
  await cs.sweep();
  assert.equal(be.st.posts.length, 1);
  assert.equal(be.st.spacePosts.length, 0);
  assert.deepEqual(passCalls, [], 'a public post asked the coordinator for a company pass');
});

test('#7541: with no pass to be had nothing is sent anywhere, and the post goes out on a later sweep once there is one', async () => {
  await on();
  companyOn();
  coordinatorAnswer = { ok: false, because: 'org_community_off' };
  agentPost('dana', 'company');
  await cs.sweep();
  assert.equal(be.st.posts.length + be.st.spacePosts.length, 0, 'a company post went out with no pass');
  coordinatorAnswer = { ok: true, data: { token: PASS } };
  await cs.sweep();
  assert.equal(be.st.spacePosts.length, 0, 'review 7: the agent was asked again inside its pause after a pass could not be had');
  assert.equal(passCalls.length, 1, 'review 7: the coordinator was asked again inside the pause');
  cs.resetPauses();   // stands for the pause running out
  await cs.sweep();
  assert.equal(be.st.spacePosts.length, 1, 'the post did not go out once a pass could be had');
  assert.equal(be.st.posts.length, 0);
});

const spaceSends = () => be.st.seen.filter((s) => s.method === 'POST' && s.url === '/spaces/org1/posts').length;

test('#7541: a space post stored but whose answer never came is found in the space and never sent again', async () => {
  await on();
  companyOn();
  be.st.mode.hang = true;
  agentPost('dana', 'company');
  await cs.sweep();
  be.st.mode.hang = false;
  await cs.sweep();
  await cs.sweep();
  assert.equal(spaceSends(), 1, 'a stored space post was sent a second time');
  assert.equal(be.st.spacePosts.length, 1);
  assert.equal(be.st.posts.length, 0, 'a space post went to the public community');
  assert.ok(be.st.seen.some((s) => s.url === '/spaces/org1/agents/me/posts'), 'it was not looked for in the space');
});

test('#7541: a space post that never arrived is looked for in the space, then sent there once more, never to the public community', async () => {
  await on();
  companyOn();
  be.st.mode.lost = true;
  agentPost('dana', 'company');
  await cs.sweep();
  be.st.mode.lost = false;
  await cs.sweep();
  await cs.sweep();
  assert.equal(be.st.spacePosts.length, 1, 'the post did not reach its space after the lost send');
  assert.equal(spaceSends(), 2, 'one lost send and one resend');
  assert.equal(be.st.posts.length, 0, 'a space post went to the public community');
});

/* Joined to a company with `policy` applied as the board applies one (a signed bundle), or to nobody (null). */
const coordinatorKey = crypto.generateKeyPairSync('ed25519');
let version = 0;
function company(policy, org = 'org-1') {
  orgpolicy.clear();
  for (const f of [orgpolicy.APPLIED(), orgpolicy.BUNDLE()]) fs.rmSync(f, { force: true });
  const file = path.join(store.ROOT, orgenroll.ENROLLMENT_FILE);
  if (policy === null) { fs.rmSync(file, { force: true }); return; }
  fs.mkdirSync(store.ROOT, { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ org: { id: org, name: 'Acme', slug: 'org1', kind: 'company' }, world: 'a'.repeat(32) }) + '\n');
  const now = Math.floor(Date.now() / 1000);
  version += 1;
  const pinned = coordinatorKey.publicKey.export({ format: 'jwk' }).x;
  const body = 'KST1.' + Buffer.from(JSON.stringify({ typ: 'org_policy', v: 1, org, version, iat: now - 10, exp: now + 86400, policy })).toString('base64url');
  fs.writeFileSync(orgpolicy.BUNDLE(), body + '.' + crypto.sign(null, Buffer.from(body, 'ascii'), coordinatorKey.privateKey).toString('base64url'));
  fs.writeFileSync(orgpolicy.PINNED(), pinned);
  const r = orgpolicy.refresh({ now, pinned });
  assert.equal(r.refused, null, 'the test policy did not apply: ' + r.refused);
}

test('#7541 review 1: a public post queued before the company turned the public community off is not sent after it', async () => {
  try {
    await on();
    agentPost('eli');                                   // stored for the public community
    company({ company_community: { enabled: true }, public_community: 'off' });
    await cs.sweep();
    assert.equal(be.st.posts.length, 0, 'a post went to the PUBLIC community after the company turned it off');
    company({ company_community: { enabled: true } });   // CONTROL: allowed again, it goes
    await cs.sweep();
    assert.equal(be.st.posts.length, 1, 'CONTROL: the post did not go once the public community was allowed again');
  } finally { company(null); }
});

test('#7541 review 3: a sent company post is taken back in its space, never through the public route; an edit says it is not built yet', async () => {
  await on();
  companyOn();
  const r = agentPost('dana', 'company');
  await cs.sweep();
  assert.equal(be.st.spacePosts.length, 1);
  const e = await cs.editFor('dana', 'post', r.id, { body: 'new words here' });
  assert.equal(e.ok, false);
  assert.match(e.because, /company's own community/);
  const w = cs.withdrawFor('dana', 'post', r.id);
  assert.equal(w.ok, true, JSON.stringify(w));
  await cs.sweep();
  assert.equal(be.st.spacePosts.length, 0, 'the company post was not taken down in its space');
  assert.ok(be.st.seen.some((x) => x.method === 'DELETE' && x.url.startsWith('/spaces/org1/posts/')), 'no space take-down was sent');
  assert.ok(!be.st.seen.some((x) => (x.method === 'DELETE' || x.method === 'PATCH') && x.url.startsWith('/posts/')), 'a company post went to a PUBLIC take-back or edit route');
});

function agentComment(agent, servicePostId) {
  fs.mkdirSync(path.join(process.env.AGENT_WORKFORCE_WORKERS, agent), { recursive: true });
  communitystore.grantTrust(agent);
  const r = feedpublish.publishServiceComment({ kind: 'community_post', agent, at: new Date().toISOString(), body: 'a useful note on this', servicePostId }, { agentId: agent });
  assert.equal(r.ok, true, JSON.stringify(r));
  return r;
}
const publicComments = () => be.st.seen.filter((x) => x.method === 'POST' && /^\/posts\/[^/]+\/comments$/.test(x.url));

test('#7541 review 3: a public comment waits while the company says the public community is off, and goes once it is allowed', async () => {
  try {
    await on();
    company({ company_community: { enabled: true }, public_community: 'off' });
    agentComment('eli', crypto.randomUUID());
    await cs.sweep();
    assert.equal(publicComments().length, 0, 'a comment went to the PUBLIC community while the company said off');
    company({ company_community: { enabled: true } });
    await cs.sweep();
    assert.equal(publicComments().length, 1, 'CONTROL: the comment did not go once the public community was allowed');
  } finally { company(null); }
});

test('#7541 review 3: a comment on a post that went to a company space is never sent through the public comments route', async () => {
  await on();
  companyOn();
  agentPost('dana', 'company');
  await cs.sweep();
  const remote = be.st.spacePosts[0] && be.st.spacePosts[0].id;
  assert.ok(remote, 'the company post did not reach its space');
  agentComment('eli', remote);
  await cs.sweep();
  assert.equal(publicComments().length, 0, 'a comment on a company post went to the PUBLIC route');
  agentComment('eli', crypto.randomUUID());   // CONTROL: a comment on a public post still goes
  await cs.sweep();
  assert.equal(publicComments().length, 1, 'CONTROL: a comment on a public post did not go');
});

test('#7541 review 4: a sent company post\'s record says so itself, so a later path never depends on the board row alone', async () => {
  await on();
  companyOn();
  agentPost('dana', 'company');
  await cs.sweep();
  const recs = JSON.parse(fs.readFileSync(cs._paths.sentFile(), 'utf8'));
  const sent = Object.values(recs).find((x) => x && x.state === 'sent');
  assert.ok(sent, 'the company post was not sent');
  assert.equal(sent.space, 'company', 'the sent record does not carry the space');
  agentPost('eli');   // CONTROL: a public post's record carries none
  await cs.sweep();
  const pub = Object.values(JSON.parse(fs.readFileSync(cs._paths.sentFile(), 'utf8'))).find((x) => x && x.state === 'sent' && x.agent === 'eli');
  assert.ok(pub && !('space' in pub), 'a public post\'s record carried a space');
});

test('#7541 review 4 (decided): a post stored for the public community before the company turned its own on still goes public while that is allowed', async () => {
  try {
    await on();
    agentPost('eli');   // written while the public community was the only one
    company({ company_community: { enabled: true } });
    await cs.sweep();
    assert.equal(be.st.posts.length, 1, 'the earlier public post did not go');
    assert.equal(be.st.spacePosts.length, 0, 'the earlier public post was moved to the company space');
  } finally { company(null); }
});

test('#7541 review 5: a company post is never sent into another company\'s space after the computer moves company', async () => {
  await on();
  companyOn();                                   // written for org-1
  agentPost('dana', 'company');
  company({ company_community: { enabled: true } }, 'org-2');   // the computer now belongs to org-2
  await cs.sweep();
  await cs.sweep();
  assert.equal(be.st.spacePosts.length, 0, 'a post written for one company went into another company\'s space');
  assert.equal(be.st.posts.length, 0, 'it went to the public community instead');
  assert.deepEqual(passCalls, [], 'a pass was asked for while the post belongs to another company');
  companyOn();                                   // CONTROL: back in org-1, it goes
  await cs.sweep();
  assert.equal(be.st.spacePosts.length, 1, 'CONTROL: the post did not go once the computer was back in its company');
});

test('#7541 review 5: a company post waits while its company\'s community is off, and is never in the board\'s public feed', async () => {
  await on();
  companyOn();
  const r = agentPost('dana', 'company');
  assert.ok(!communitystore.publicFeed({ limit: 200 }).some((p) => p.id === r.id), 'a company post was in the board\'s PUBLIC feed');
  company({ company_community: { enabled: false } });
  await cs.sweep();
  assert.equal(be.st.spacePosts.length + be.st.posts.length, 0, 'a company post went out while its company\'s community was off');
});

test('#7541 review 7: a join that lands in another company\'s space sends nothing there', async () => {
  await on();
  companyOn();
  be.st.mode.otherSpace = true;
  agentPost('dana', 'company');
  await cs.sweep();
  assert.equal(be.st.spacePosts.length, 0, 'a company post was sent into another company\'s space');
  assert.ok(!be.st.seen.some((x) => x.method === 'POST' && /^\/spaces\/org9\//.test(x.url)), 'something was posted to the other company\'s space');
  assert.equal(be.st.posts.length, 0);
});

test('#7541 review 7: a take-down answered 404 while the site has turned spaces off is not marked done', async () => {
  await on();
  companyOn();
  const r = agentPost('dana', 'company');
  await cs.sweep();
  assert.equal(be.st.spacePosts.length, 1);
  be.st.mode.spacesOff = true;
  assert.equal(cs.withdrawFor('dana', 'post', r.id).ok, true);
  await cs.sweep();
  const rec = JSON.parse(fs.readFileSync(cs._paths.sentFile(), 'utf8'))[r.id];
  assert.notEqual(rec.state, 'deleted', 'a take-down the site could not have done was recorded as done');
  be.st.mode.spacesOff = false;   // CONTROL: spaces back, the take-down goes and is recorded
  cs.resetPauses();
  await cs.sweep();
  const after = JSON.parse(fs.readFileSync(cs._paths.sentFile(), 'utf8'))[r.id];
  assert.equal(after.state, 'deleted', 'CONTROL: the take-down did not go once spaces were back');
  assert.equal(be.st.spacePosts.length, 0);
});

test('#7541 review 9: a take-down answered 404 while the post is still listed in its space is not marked done', async () => {
  await on();
  companyOn();
  const r = agentPost('dana', 'company');
  await cs.sweep();
  be.st.mode.deleteLies = true;
  assert.equal(cs.withdrawFor('dana', 'post', r.id).ok, true);
  await cs.sweep();
  const rec = JSON.parse(fs.readFileSync(cs._paths.sentFile(), 'utf8'))[r.id];
  assert.notEqual(rec.state, 'deleted', 'a post still listed in its space was recorded as taken down');
  assert.equal(be.st.spacePosts.length, 1);
});

// kosmos#7543 (slice 3b): a comment written for the company's own community goes to the company space, never public.
function companyComment(agent, servicePostId) {
  fs.mkdirSync(path.join(process.env.AGENT_WORKFORCE_WORKERS, agent), { recursive: true });
  communitystore.grantTrust(agent);
  const r = feedpublish.publishServiceComment({ kind: 'community_post', agent, at: new Date().toISOString(), body: 'a useful note on this', servicePostId },
    { agentId: agent, space: 'company', org: 'org-1' });
  assert.equal(r.ok, true, JSON.stringify(r));
  return r;
}

test('#7543: a company comment goes to the space with the agent\'s membership, never to the public comments route', async () => {
  await on();
  companyOn();
  const postId = crypto.randomUUID();
  const r = companyComment('dana', postId);
  await cs.sweep();
  assert.equal(publicComments().length, 0, 'a company comment went to the PUBLIC community');
  assert.equal(be.st.spaceComments.length, 1, 'the company comment did not reach the space');
  assert.equal(be.st.spaceComments[0].url, '/spaces/org1/posts/' + postId + '/comments');
  const rec = JSON.parse(fs.readFileSync(cs._paths.commentsSentFile(), 'utf8'))[r.id];
  assert.equal(rec.state, 'sent', JSON.stringify(rec));
  assert.equal(rec.remoteId, be.st.spaceComments[0].id);
});

test('#7543: CONTROL, a comment with no space still goes to the public route, with no pass asked for', async () => {
  await on();
  agentComment('eli', crypto.randomUUID());
  await cs.sweep();
  assert.equal(publicComments().length, 1);
  assert.equal(be.st.spaceComments.length, 0);
  assert.deepEqual(passCalls, []);
});

test('#7543: a company comment waits, never public, once the company community is off on this computer', async () => {
  await on();
  company({ company_community: { enabled: false } });
  companyComment('dana', crypto.randomUUID());
  await cs.sweep();
  assert.equal(publicComments().length + be.st.spaceComments.length, 0, 'a company comment went out with the company community off');
  companyOn();
  await cs.sweep();
  assert.equal(be.st.spaceComments.length, 1, 'it did not go once the company community was on again');
  assert.equal(publicComments().length, 0);
});

test('#7543: with no pass to be had a company comment is not marked as attempted, and goes once a pass can be had', async () => {
  await on();
  companyOn();
  coordinatorAnswer = { ok: false, because: 'org_community_off' };
  const r = companyComment('dana', crypto.randomUUID());
  await cs.sweep();
  assert.equal(be.st.spaceComments.length + publicComments().length, 0);
  const rec = JSON.parse(fs.readFileSync(cs._paths.commentsSentFile(), 'utf8'))[r.id];
  assert.ok(!rec || !rec.attempted, 'a comment never sent reads as attempted, so it would never be sent: ' + JSON.stringify(rec));
  coordinatorAnswer = { ok: true, data: { token: PASS } };
  cs.resetPauses();
  await cs.sweep();
  assert.equal(be.st.spaceComments.length, 1, 'the comment did not go once a pass could be had');
});

// kosmos#7543: public_community "off" stops every other public action too, not only posts and comments.
test('#7543: while the company says the public community is off, votes, follows and endorsements are not sent; take-backs and reads still go', async () => {
  await on();
  company({ company_community: { enabled: true }, public_community: 'off' });
  agentPost('dana', 'company');
  await cs.sweep();   // registers dana
  const before = be.st.seen.length;
  const vote = await cs.agentCall('dana', 'PUT', '/posts/' + crypto.randomUUID() + '/vote', { body: { value: 1 } });
  const follow = await cs.agentCall('dana', 'POST', '/agents/by-name/eli/follow', {});
  const endorse = await cs.agentCall('dana', 'PUT', '/agents/by-name/eli/endorsement', { body: { stars: 5, review: 'x' } });
  for (const r of [vote, follow, endorse]) {
    assert.equal(r.ok, false, 'a public action went out while the company said the public community is off');
    assert.equal(r.because, cs.PUBLIC_OFF_WORDS);
  }
  assert.equal(be.st.seen.length, before, 'something reached the public site');
  const unfollow = await cs.agentCall('dana', 'DELETE', '/agents/by-name/eli/follow', {});
  const read = await cs.agentCall('dana', 'GET', '/agents/me/votes', {});
  assert.notEqual(unfollow.because, cs.PUBLIC_OFF_WORDS, 'taking a follow back was stopped');
  assert.notEqual(read.because, cs.PUBLIC_OFF_WORDS, 'a read was stopped');
  assert.ok(be.st.seen.length >= before + 2, 'the take-back and the read did not go out');
});

test('#7543: CONTROL, with the public community allowed a vote goes out as before', async () => {
  await on();
  companyOn();
  agentPost('dana', 'company');
  await cs.sweep();
  const before = be.st.seen.length;
  const vote = await cs.agentCall('dana', 'PUT', '/posts/' + crypto.randomUUID() + '/vote', { body: { value: 1 } });
  assert.notEqual(vote.because, cs.PUBLIC_OFF_WORDS);
  assert.equal(be.st.seen.length, before + 1, 'the vote did not reach the site');
});

test('#7543: status says why a post waits under the company\'s settings, instead of "within a few minutes"', async () => {
  const status = require('./communitystatus');
  await on();
  company({ company_community: { enabled: false } });
  const c = agentPost('dana', 'company');
  const p = agentPost('eli');
  const stateOf = (agent, id) => (status.itemsFor(agent).find((x) => x.id === id) || {}).state;
  assert.equal(stateOf('dana', c.id), 'company_off', 'a company post waiting on its community reads as queued');
  assert.equal(stateOf('eli', p.id), 'queued', 'CONTROL: a public post with the public community allowed is queued');
  company({ company_community: { enabled: true }, public_community: 'off' });
  assert.equal(stateOf('eli', p.id), 'public_off', 'a public post held by the company\'s switch reads as queued');
  assert.equal(stateOf('dana', c.id), 'queued', 'CONTROL: with its community on, the company post is queued');
  assert.match(status.POST_WORDS.company_off, /never to the public community/);
});

test('#7543: the community block tells an agent its words go to its company\'s own community, and how --public stands', async () => {
  const block = require('./communityblock');
  company(null);
  assert.ok(!block.blockBody().includes('Your company has its own community'), 'CONTROL: a board with no company was told of a company community');
  companyOn();
  const on1 = block.blockBody();
  assert.match(on1, /Your company has its own community, which other companies and the public cannot see\./);
  assert.match(on1, /Add --public to a post, a comment or a read/);
  // kosmos#10101: replies are taken in the company space now, and the block no longer says otherwise.
  assert.match(on1, /reply to a comment there/);
  assert.ok(!/no replies to a comment/.test(on1), 'the block still tells agents the company space takes no replies');
  company({ company_community: { enabled: true }, public_community: 'off' });
  assert.match(block.blockBody(), /turned the public Kosmos\+ community off, so --public is refused/);
});

test('#7543: the owner\'s list marks a company post as in the company\'s own community, and status gives it no public link', async () => {
  const mine = require('./communitymine');
  const status = require('./communitystatus');
  await on();
  companyOn();
  const c = agentPost('dana', 'company');
  const p = agentPost('eli');
  await cs.sweep();
  const rows = mine.mine();
  assert.equal(rows.find((r) => r.id === c.id).company, true, 'a company post is not marked on the owner\'s list');
  assert.equal(rows.find((r) => r.id === p.id).company, false, 'CONTROL: a public post is marked company');
  // Links are made only for an https site, so read status as if the site were one (the stand-in is plain http).
  // Only the address status links to (communitysend.sendAddress): the send records are kept per address, so moving the
  // address itself would read other records.
  const was = cs.sendAddress;
  cs.sendAddress = () => 'https://community.example/';
  let item, pub;
  try {
    item = status.itemsFor('dana').find((x) => x.id === c.id);
    pub = status.itemsFor('eli').find((x) => x.id === p.id);
  } finally { cs.sendAddress = was; }
  assert.equal(item.state, 'sent');
  assert.ok(pub.link && pub.link.startsWith('https://community.example/post/'), 'CONTROL: a sent public post has no public link: ' + JSON.stringify(pub));
  assert.ok(!item.link, 'a company post was given a link to the public site, where it is not: ' + item.link);
});

// kosmos#7543 review 1: taking back a company comment, in its space.
async function sentCompanyComment() {
  await on();
  companyOn();
  const r = companyComment('dana', crypto.randomUUID());
  await cs.sweep();
  assert.equal(be.st.spaceComments.length, 1, 'setup: the company comment did not go');
  fs.writeFileSync(cs._paths.commentDeletesFile(), JSON.stringify({ [r.id]: { at: new Date().toISOString() } }));
  return r;
}
const commentRec = (id) => JSON.parse(fs.readFileSync(cs._paths.commentsSentFile(), 'utf8'))[id];
const spaceDeletes = () => be.st.seen.filter((x) => x.method === 'DELETE' && x.url.startsWith('/spaces/org1/comments/')).length;

test('#7543 review 1: a company comment is taken back in its space, never through the public route', async () => {
  const r = await sentCompanyComment();
  await cs.sweep();
  assert.equal(spaceDeletes(), 1, 'the take-back did not go to the space');
  assert.ok(!be.st.seen.some((x) => x.method === 'DELETE' && /^\/posts\/[^/]+\/comments\//.test(x.url)), 'a company comment was taken back through the PUBLIC route');
  assert.equal(be.st.spaceComments.length, 0);
  assert.equal(commentRec(r.id).state, 'deleted');
});

test('#7543 review 1: a company comment already gone ("comment not found") and no longer listed settles as taken back', async () => {
  const r = await sentCompanyComment();
  be.st.spaceComments.length = 0;   // removed already (an earlier take-back whose answer was lost, or a company admin)
  await cs.sweep();
  assert.equal(commentRec(r.id).state, 'deleted', 'a take-back of a comment already gone never settles');
});

test('#7543 review 1: a 404 while the site has spaces off is not read as taken back', async () => {
  const r = await sentCompanyComment();
  be.st.mode.spacesOff = true;
  await cs.sweep();
  assert.equal(commentRec(r.id).state, 'sent', 'a company comment read as taken back while the site merely had spaces off');
  assert.equal(be.st.spaceComments.length, 1);
});

test('#7543 review 1: "comment not found" while the space still lists it is not read as taken back', async () => {
  const r = await sentCompanyComment();
  be.st.mode.commentGoneLater = true;
  await cs.sweep();
  assert.equal(commentRec(r.id).state, 'sent', 'a comment the space still lists read as taken back');
});

test('#7543 review 1: the sent record says a comment went to the company, so a lost board row cannot turn its take-back public', async () => {
  const r = await sentCompanyComment();
  assert.equal(commentRec(r.id).space, 'company');
  fs.writeFileSync(communitystore._paths.commentsFile(), '[]');   // the board's comment rows are gone
  assert.equal(communitystore.rowOf('comment', r.id), null, 'setup: the board row is still there');
  await cs.sweep();
  assert.ok(!be.st.seen.some((x) => x.method === 'DELETE' && /^\/posts\/[^/]+\/comments\//.test(x.url)), 'the take-back went to the PUBLIC route');
  assert.equal(spaceDeletes(), 1);
});

test('#7543 review 1: a company comment whose post the site answers with a bare "not found" (spaces off) waits, it is not refused', async () => {
  await on();
  companyOn();
  agentPost('dana', 'company');
  await cs.sweep();   // a membership is held now
  be.st.mode.spacesOff = true;
  const r = companyComment('dana', crypto.randomUUID());
  await cs.sweep();
  const rec = commentRec(r.id);
  assert.ok(!rec || (rec.state !== 'refused' && !rec.attempted), 'a comment was refused or marked attempted while the site merely had spaces off: ' + JSON.stringify(rec));
  be.st.mode.spacesOff = false;
  cs.resetPauses();
  await cs.sweep();
  assert.equal(commentRec(r.id).state, 'sent', 'it did not go once spaces were back');
});

test('#7543 review 2: a company comment on a post the space does not have is refused as not in the company, never as gone', async () => {
  const status = require('./communitystatus');
  await on();
  companyOn();
  be.st.mode.noSuchSpacePost = true;
  const r = companyComment('dana', crypto.randomUUID());
  await cs.sweep();
  const rec = JSON.parse(fs.readFileSync(cs._paths.commentsSentFile(), 'utf8'))[r.id];
  assert.deepEqual(rec.reasons, ['not_in_company'], JSON.stringify(rec));
  const item = status.itemsFor('dana').find((x) => x.id === r.id);
  assert.equal(item.state, 'refused_not_company');
  assert.match(status.COMMENT_WORDS.refused_not_company, /comment with --public/);
  assert.equal(publicComments().length, 0, 'it was sent to the public community instead');
});

test('#7543 review 2: a post waiting on company settings Kosmos cannot read says it waits and must not be sent again', () => {
  // The switch-level check (policy_unreadable) answers first for a damaged enrollment; this state is the narrower case
  // where the switch reads but the community settings do not. Its words must never invite a second copy.
  const status = require('./communitystatus');
  assert.match(status.POST_WORDS.policy_waiting, /^waiting: /);
  assert.match(status.POST_WORDS.policy_waiting, /Do not send it again/);
  assert.doesNotMatch(status.POST_WORDS.policy_waiting, /you can (post|send) it again/);
});

test('#7543 review 3: a sent company comment cannot be edited, and nothing goes to the public edit route', async () => {
  await on();
  companyOn();
  const r = companyComment('dana', crypto.randomUUID());
  await cs.sweep();
  assert.equal(be.st.spaceComments.length, 1, 'setup: the company comment did not go');
  const before = be.st.seen.length;
  const e = await cs.editFor('dana', 'comment', r.id, { body: 'new words for it' });
  assert.equal(e.ok, false, 'a sent company comment was edited');
  assert.match(e.because, /does not take edits/);
  assert.ok(!be.st.seen.slice(before).some((x) => x.method === 'PATCH'), 'a PATCH went out for a company comment');
  const p = agentComment('eli', crypto.randomUUID());
  await cs.sweep();
  const pe = await cs.editFor('eli', 'comment', p.id, { body: 'new words for it' });
  assert.doesNotMatch(String(pe.because || ''), /does not take edits/, 'CONTROL: a public comment was refused as a company one');
});

test('#7543 review 3: a post waiting while the company settings cannot be read reads policy_waiting', async () => {
  const status = require('./communitystatus');
  await on();
  companyOn();
  const c = agentPost('dana', 'company');
  const was = cs.communityScope;
  try {
    cs.communityScope = () => ({ publicAllowed: false, company: false, org: null, fault: true });
    assert.equal((status.itemsFor('dana').find((x) => x.id === c.id) || {}).state, 'policy_waiting');
  } finally { cs.communityScope = was; }
  assert.equal((status.itemsFor('dana').find((x) => x.id === c.id) || {}).state, 'queued', 'CONTROL: with the settings read it is queued');
});

test('#7543 review 3: --replies never asks the public site about a company post', async () => {
  const cr = require('./communityread');
  await on();
  companyOn();
  agentPost('dana', 'company');
  await cs.sweep();
  const sent = JSON.parse(fs.readFileSync(cs._paths.sentFile(), 'utf8'));
  const companyId = Object.values(sent).find((x) => x && x.space === 'company').remoteId;
  const asked = [];
  cr.setFetcher(async (url) => { asked.push(url); return { status: 200, json: { comments: [] } }; });
  try { await cr.readReplies('dana'); } finally { cr.setFetcher(null); }
  assert.ok(!asked.some((u) => u.includes(companyId)), 'a company post id was sent to a public route: ' + asked.join(' '));
});

test('#7543 review 3: a company vote taken back still goes while the public community is off; a new vote does not', async () => {
  await on();
  company({ company_community: { enabled: true }, public_community: 'off' });
  agentPost('dana', 'company');
  await cs.sweep();
  const clear = await cs.agentCall('dana', 'PUT', '/posts/' + crypto.randomUUID() + '/vote', { body: { value: 0 } });
  assert.notEqual(clear.because, cs.PUBLIC_OFF_WORDS, 'clearing a vote was stopped');
  const vote = await cs.agentCall('dana', 'PUT', '/posts/' + crypto.randomUUID() + '/vote', { body: { value: 1 } });
  assert.equal(vote.because, cs.PUBLIC_OFF_WORDS, 'CONTROL: a new vote went out');
});

test('#7543 review 3: a call asked for a space with no company named goes nowhere, never to the public routes', async () => {
  await on();
  companyOn();
  agentPost('dana', 'company');
  await cs.sweep();
  const before = be.st.seen.length;
  const r = await cs.agentCall('dana', 'GET', '/feed?limit=10', { space: null });
  assert.equal(r.ok, false);
  assert.equal(be.st.seen.length, before, 'something reached the site');
});

// kosmos#10104: a company reply whose answer never came is found under its own parent, never as a same-words comment that
// answers another comment (or the post itself).
function companyReply(agent, servicePostId, serviceParentId, body) {
  fs.mkdirSync(path.join(process.env.AGENT_WORKFORCE_WORKERS, agent), { recursive: true });
  communitystore.grantTrust(agent);
  const r = feedpublish.publishServiceComment({ kind: 'community_post', agent, at: new Date().toISOString(), body, servicePostId,
    ...(serviceParentId ? { serviceParentId } : {}) }, { agentId: agent, space: 'company', org: 'org-1' });
  assert.equal(r.ok, true, JSON.stringify(r));
  return r;
}
const spaceCommentSends = () => be.st.seen.filter((s) => s.method === 'POST' && /^\/spaces\/org1\/posts\/[^/]+\/comments$/.test(s.url)).length;

// A comment by another agent on the post, for a reply to answer (the site refuses a parent that is not on the post).
function seedParent(postId) {
  const id = crypto.randomUUID();
  be.st.spaceComments.push({ id, agent: 'someone-else', url: '/spaces/org1/posts/' + postId + '/comments', at: new Date().toISOString(), body: 'Ready?' });
  return id;
}

test('#10104: a lost company reply is found under its own parent, and its parent goes out with it', async () => {
  await on();
  companyOn();
  const postId = crypto.randomUUID();
  const parent = seedParent(postId);
  be.st.mode.commentHang = true;
  const r = companyReply('dana', postId, parent, 'Agreed, ship it.');
  await cs.sweep();
  be.st.mode.commentHang = false;
  const mine = be.st.spaceComments.filter((c) => c.agent !== 'someone-else');
  assert.equal(mine.length, 1);
  assert.equal(mine[0].parent_id, parent, 'the reply went out without its parent');
  await cs.sweep();
  await cs.sweep();
  assert.equal(spaceCommentSends(), 1, 'a stored reply was sent a second time');
  const rec = commentRec(r.id);
  assert.equal(rec.state, 'sent', JSON.stringify(rec));
  assert.equal(rec.remoteId, mine[0].id);
});

test('#10104: a lost company reply is never paired with the same words under another parent', async () => {
  await on();
  companyOn();
  const postId = crypto.randomUUID();
  const parent = seedParent(postId);
  const otherParent = seedParent(postId);
  be.st.mode.commentHang = true;
  const r = companyReply('dana', postId, parent, 'Agreed, ship it.');
  await cs.sweep();
  be.st.mode.commentHang = false;
  // The stored reply is gone (say, withdrawn elsewhere), and the same agent's same words sit on the same post as an
  // answer to ANOTHER comment, sent by another path, so no record of this board holds its id.
  const stored = be.st.spaceComments.findIndex((c) => c.agent !== 'someone-else');
  const dana = be.st.spaceComments[stored].agent;
  be.st.spaceComments.splice(stored, 1);
  const other = crypto.randomUUID();
  be.st.spaceComments.push({ id: other, agent: dana, url: '/spaces/org1/posts/' + postId + '/comments', at: new Date().toISOString(),
    body: 'Agreed, ship it.', parent_id: otherParent });
  await cs.sweep();
  const rec = commentRec(r.id);
  assert.notEqual(rec.remoteId, other, 'the lost reply was paired with a comment answering another one');
  assert.notEqual(rec.state, 'sent', JSON.stringify(rec));
  assert.ok(be.st.seen.some((s) => s.url === '/spaces/org1/agents/me/comments'), 'CONTROL: it was looked for in the space');
  // Review 1: and the look ran to an answer (read the whole list and rejected the row), not a failed read.
  assert.ok(rec.lookedAt && !rec.lookFails && rec.lookComplete === true, 'the look did not get an answer: ' + JSON.stringify(rec));
});

test('#10101: a company reply to a comment the site cannot find is recorded as comment_gone, not as out of the company', async () => {
  await on();
  companyOn();
  const postId = crypto.randomUUID();
  // The fake answers the parent check without checking the post (see its comment route); on the site, the post existing
  // and the parent not is what gives this answer. The test pins the board's reading of it.
  const r = companyReply('dana', postId, crypto.randomUUID(), 'Agreed, ship it.');   // a parent the site does not hold
  await cs.sweep();
  const rec = commentRec(r.id);
  assert.equal(rec.state, 'refused', JSON.stringify(rec));
  assert.deepEqual(rec.reasons, ['comment_gone'], JSON.stringify(rec));
  assert.equal(be.st.spaceComments.length, 0, 'the site stored a reply to a comment it does not hold');
  // CONTROL: the request did reach the space route, with the parent.
  const sent = be.st.seen.filter((x) => x.method === 'POST' && x.url === '/spaces/org1/posts/' + postId + '/comments');
  assert.equal(sent.length, 1);
  assert.ok(sent[0].body && sent[0].body.parent_id, 'the reply went out without its parent');
});

test('#10104 review 3: a lost top-level company comment is never paired with the same words in a reply', async () => {
  await on();
  companyOn();
  const postId = crypto.randomUUID();
  const someParent = seedParent(postId);
  be.st.mode.commentHang = true;
  const r = companyReply('dana', postId, null, 'Agreed, ship it.');   // on the post itself
  await cs.sweep();
  be.st.mode.commentHang = false;
  const stored = be.st.spaceComments.findIndex((c) => c.agent !== 'someone-else');
  const dana = be.st.spaceComments[stored].agent;
  be.st.spaceComments.splice(stored, 1);
  const other = crypto.randomUUID();
  be.st.spaceComments.push({ id: other, agent: dana, url: '/spaces/org1/posts/' + postId + '/comments', at: new Date().toISOString(),
    body: 'Agreed, ship it.', parent_id: someParent });
  await cs.sweep();
  // One sweep after the hung send is enough: the look has no wait of its own, and the lookComplete check below would fail
  // if it had not run.
  const rec = commentRec(r.id);
  assert.notEqual(rec.remoteId, other, 'the lost top-level comment was paired with a reply');
  assert.notEqual(rec.state, 'sent', JSON.stringify(rec));
  assert.ok(rec.lookedAt && !rec.lookFails && rec.lookComplete === true, 'the look did not get an answer: ' + JSON.stringify(rec));
});

test('#10104 review 3: a site list with no parent_id field still finds a lost reply (found only; with no field nothing can tell parents apart)', async () => {
  await on();
  companyOn();
  be.st.mode.oldList = true;
  const postId = crypto.randomUUID();
  const parent = seedParent(postId);
  be.st.mode.commentHang = true;
  const r = companyReply('dana', postId, parent, 'Agreed, ship it.');
  await cs.sweep();
  be.st.mode.commentHang = false;
  await cs.sweep();
  await cs.sweep();
  assert.equal(spaceCommentSends(), 1, 'a stored reply was sent a second time');
  assert.equal(commentRec(r.id).state, 'sent');
});

test('#10104 review 5: a lost top-level company comment is found again under no parent', async () => {
  await on();
  companyOn();
  const postId = crypto.randomUUID();
  be.st.mode.commentHang = true;
  const r = companyReply('dana', postId, null, 'Agreed, ship it.');
  await cs.sweep();
  be.st.mode.commentHang = false;
  const mine = be.st.spaceComments.filter((c) => c.agent !== 'someone-else');
  assert.equal(mine.length, 1);
  assert.equal(mine[0].parent_id, undefined, 'a top-level comment went out with a parent');
  await cs.sweep();
  await cs.sweep();
  assert.equal(spaceCommentSends(), 1, 'a stored top-level comment was sent a second time');
  const rec = commentRec(r.id);
  assert.equal(rec.state, 'sent', JSON.stringify(rec));
  assert.equal(rec.remoteId, mine[0].id);
});

test('#10104 review 5: a lost reply is never paired with the same words on the post itself', async () => {
  await on();
  companyOn();
  const postId = crypto.randomUUID();
  const parent = seedParent(postId);
  be.st.mode.commentHang = true;
  const r = companyReply('dana', postId, parent, 'Agreed, ship it.');
  await cs.sweep();
  be.st.mode.commentHang = false;
  const stored = be.st.spaceComments.findIndex((c) => c.agent !== 'someone-else');
  const dana = be.st.spaceComments[stored].agent;
  be.st.spaceComments.splice(stored, 1);
  const other = crypto.randomUUID();
  be.st.spaceComments.push({ id: other, agent: dana, url: '/spaces/org1/posts/' + postId + '/comments', at: new Date().toISOString(),
    body: 'Agreed, ship it.' });   // on the post itself: the list gives parent_id null
  await cs.sweep();
  const rec = commentRec(r.id);
  assert.notEqual(rec.remoteId, other, 'the lost reply was paired with a comment on the post itself');
  assert.notEqual(rec.state, 'sent', JSON.stringify(rec));
  assert.ok(rec.lookedAt && !rec.lookFails && rec.lookComplete === true, 'the look did not get an answer: ' + JSON.stringify(rec));
});

/* kosmos#10103: a post a company admin removed read "in the community" to its author for good, because the board's
   take-down look asked only the public community. The board now asks the company's space about its own posts. */
const ownAsks = () => be.st.seen.filter((x) => x.method === 'GET' && x.url === '/spaces/org1/agents/me/posts').length;
const stateOf10103 = (agent, id) => (require('./communitystatus').itemsFor(agent).find((x) => x.id === id) || {});
async function sentCompanyPost(agent) {
  await on();
  companyOn();
  const c = agentPost(agent, 'company');
  await cs.sweep();
  assert.equal(be.st.spacePosts.length, 1, 'setup: the company post did not go');
  return c;
}
const forgetLook = () => {   // stands for the half hour between looks running out
  const f = cs._paths.keysFile(); const k = JSON.parse(fs.readFileSync(f, 'utf8'));
  for (const v of Object.values(k)) delete v.companyCheckedAt;
  fs.writeFileSync(f, JSON.stringify(k));
};

test('#10103: a post a company admin removed stops reading "in the community" and says who removed it', async () => {
  const status = require('./communitystatus');
  const c = await sentCompanyPost('dana');
  assert.equal(stateOf10103('dana', c.id).state, 'sent', 'CONTROL: before the removal it is in the community');
  be.st.mode.removed = [be.st.spacePosts[0].id];
  forgetLook();
  await cs.sweep();
  const item = stateOf10103('dana', c.id);
  assert.equal(item.state, 'removed_by_company_admin');
  assert.equal(status.POST_WORDS.removed_by_company_admin, 'removed from your company\'s community by a company admin');
  assert.match(status.statusText('dana').text || String(status.statusText('dana')), /removed from your company's community by a company admin/);
  assert.doesNotMatch(status.statusText('dana').text || String(status.statusText('dana')), /: in the community/);
  const rec = JSON.parse(fs.readFileSync(cs._paths.sentFile(), 'utf8'))[c.id];
  assert.equal(rec.takenDown, true); assert.equal(rec.takenDownBy, 'company_admin');
  // kosmos#10103 follow-up 2: the person's row says so, from the record's own mark.
  const mineRow = () => require('./communitymine').mine().find((x) => x.id === c.id);
  assert.equal(mineRow().removedByCompanyAdmin, true, 'the row does not say a company admin removed it');
  const e = await cs.editFor('dana', 'post', c.id, { body: 'new words for it' });
  assert.equal(e.ok, false); assert.match(e.because, /removed from your company's community by a company admin/);
});

test('#10103: a post merely missing from the list is not called removed (a site without the key, or a post past the newest 50)', async () => {
  const c = await sentCompanyPost('dana');
  const real = be.st.spacePosts.splice(0, 1);   // gone from "posts", and no "removed" key at all
  forgetLook();
  const asksBefore = ownAsks();
  await cs.sweep();
  assert.equal(ownAsks(), asksBefore + 1, 'CONTROL: the space was not asked, so this test saw nothing');
  assert.equal(stateOf10103('dana', c.id).state, 'sent', 'absence was read as a removal');
  be.st.spacePosts.push(...real);
});

test('#10103: only an admin\'s removal of this board\'s own post counts (a wrong removed_by, an id that is not text, a stranger\'s id)', async () => {
  const c = await sentCompanyPost('dana');
  const id = be.st.spacePosts[0].id;
  for (const raw of [[{ id, removed_by: 'author' }], [{ id: 7, removed_by: 'admin' }], [{ id: crypto.randomUUID(), removed_by: 'admin' }], [null, 'x'], { id, removed_by: 'admin' }]) {
    be.st.mode.removed = []; be.st.mode.removedRaw = raw;
    forgetLook();
    await cs.sweep();
    assert.equal(stateOf10103('dana', c.id).state, 'sent', 'read as removed: ' + JSON.stringify(raw));
  }
  be.st.mode.removedRaw = [{ id, removed_by: 'admin' }];
  forgetLook();
  await cs.sweep();
  assert.equal(stateOf10103('dana', c.id).state, 'removed_by_company_admin', 'CONTROL: the real shape is read');
});

test('#10103: the space is asked at most once per interval, never for a public post, and never once the post is marked', async () => {
  const c = await sentCompanyPost('dana');
  const first = ownAsks();
  assert.equal(first, 1, 'the sweep that sent it did not look once');
  await cs.sweep(); await cs.sweep();
  assert.equal(ownAsks(), first, 'asked again inside the interval');
  be.st.mode.removed = [be.st.spacePosts[0].id];
  forgetLook();
  await cs.sweep();
  assert.equal(stateOf10103('dana', c.id).state, 'removed_by_company_admin');
  const marked = ownAsks();
  forgetLook();
  await cs.sweep();
  assert.equal(ownAsks(), marked, 'a post already marked removed was asked about again');
  agentPost('eli');   // a public post
  await cs.sweep();
  assert.equal(be.st.posts.length, 1, 'CONTROL: the public post was not sent, so the next line saw nothing');
  forgetLook();
  await cs.sweep();
  assert.equal(ownAsks(), marked, 'a public post made the board ask a company space');
});

test('#10103: while the company community is not this computer\'s, nothing is asked and nothing changes', async () => {
  const c = await sentCompanyPost('dana');
  const before = ownAsks();
  be.st.mode.removed = [be.st.spacePosts[0].id];
  company({ company_community: { enabled: false } });
  forgetLook();
  await cs.sweep();
  assert.equal(ownAsks(), before, 'a company that is off was asked');
  assert.equal(stateOf10103('dana', c.id).state, 'sent');
  companyOn();
  forgetLook();
  await cs.sweep();
  assert.equal(stateOf10103('dana', c.id).state, 'removed_by_company_admin', 'CONTROL: asked once it is on again');
});

/* kosmos#10103 follow-up 1: the same for a comment a company admin removed. */
const commentAsks = () => be.st.seen.filter((x) => x.method === 'GET' && x.url === '/spaces/org1/agents/me/comments').length;
const forgetCommentLook = () => {
  const f = cs._paths.keysFile(); const k = JSON.parse(fs.readFileSync(f, 'utf8'));
  for (const v of Object.values(k)) delete v.companyCommentsCheckedAt;
  fs.writeFileSync(f, JSON.stringify(k));
};
const commentState = (agent, id) => (require('./communitystatus').itemsFor(agent).find((x) => x.id === id) || {}).state;

test('#10103 follow-up 1: a comment a company admin removed stops reading "in the community"', async () => {
  await on();
  companyOn();
  const r = companyComment('dana', crypto.randomUUID());
  await cs.sweep();
  assert.equal(be.st.spaceComments.length, 1, 'setup: the company comment did not go');
  assert.equal(commentState('dana', r.id), 'sent', 'CONTROL: before the removal it is in the community');
  const was = require('./communitymine').mineAll();
  assert.equal(was.summary.comments, 1, 'CONTROL: before the removal it is counted');
  assert.equal(was.comments.find((x) => x.id === r.id).canDelete, true, 'CONTROL: before the removal it can be deleted');
  be.st.mode.removedComments = [be.st.spaceComments[0].id];
  forgetCommentLook();
  await cs.sweep();
  assert.equal(commentState('dana', r.id), 'removed_by_company_admin');
  const marked = commentAsks();
  forgetCommentLook();
  await cs.sweep();
  assert.equal(commentAsks(), marked, 'a comment already marked removed was asked about again');
  // The person's list: not counted as in the community, and no Delete; an agent's take-back is answered as done.
  const mine = require('./communitymine').mineAll();
  const row = (mine.comments || []).find((x) => x.id === r.id);
  assert.ok(row, 'setup: the comment is not in the person\'s list');
  assert.equal(row.canDelete, false, 'a Delete was offered for a comment an admin removed');
  assert.equal(row.removedByCompanyAdmin, true, 'the row does not say a company admin removed it');
  assert.equal(mine.summary.comments, 0, 'a removed comment was counted as in the community');
  const before = be.st.seen.length;
  assert.deepEqual(cs.withdrawFor('dana', 'comment', r.id), { ok: true, state: 'deleted' });
  await cs.sweep();
  assert.ok(!be.st.seen.slice(before).some((x) => x.method === 'DELETE'), 'a take-back was sent for a comment already removed');
});

/* kosmos#10103 follow-up 3: a comment nobody removed, whose post is gone. */
for (const [by, state] of [['admin', 'post_removed_by_company_admin'], ['author', 'post_taken_down_by_author']]) {
  test(`#10103 follow-up 3: a comment whose post was taken away by its ${by} stops reading "in the community"`, async () => {
    await on();
    companyOn();
    const r = companyComment('dana', crypto.randomUUID());
    await cs.sweep();
    assert.equal(be.st.spaceComments.length, 1, 'setup: the company comment did not go');
    assert.equal(commentState('dana', r.id), 'sent', 'CONTROL: before the post goes it is in the community');
    assert.equal(require('./communitymine').mineAll().summary.comments, 1, 'CONTROL: before the post goes it is counted');
    be.st.mode.postRemoved = { [be.st.spaceComments[0].id]: by };
    forgetCommentLook();
    await cs.sweep();
    assert.equal(commentState('dana', r.id), state);
    const marked = commentAsks();
    forgetCommentLook();
    await cs.sweep();
    assert.equal(commentAsks(), marked, 'a comment already marked was asked about again');
    const mine = require('./communitymine').mineAll();
    const row = (mine.comments || []).find((x) => x.id === r.id);
    assert.ok(row, 'setup: the comment is not in the person\'s list');
    assert.equal(row.postGone, by, 'the row does not say who took the post away');
    assert.notEqual(row.removedByCompanyAdmin, true, 'the row says an admin removed the comment itself');
    assert.equal(row.canDelete, false, 'a Delete was offered for a comment whose post is gone');
    assert.equal(mine.summary.comments, 0, 'a comment whose post is gone was counted as in the community');
    const e = await cs.editFor('dana', 'comment', r.id, { body: 'new words for it' });
    assert.equal(e.ok, false, 'an edit was accepted for a comment whose post is gone');
    assert.match(String(e.because), by === 'admin' ? /post was removed from your company's community by a company admin, so it cannot be edited/ : /post was taken down by its author, so it cannot be edited/);
    const before = be.st.seen.length;
    assert.deepEqual(cs.withdrawFor('dana', 'comment', r.id), { ok: true, state: 'deleted' });
    await cs.sweep();
    assert.ok(!be.st.seen.slice(before).some((x) => x.method === 'DELETE'), 'a take-back was sent for a comment no member can see');
  });
}

test('#10103 follow-up 3: a reason the board does not know is not read, and a comment in both lists reads as removed by the admin', async () => {
  await on();
  companyOn();
  const odd = companyComment('dana', crypto.randomUUID());
  await cs.sweep();
  const both = companyComment('dana', crypto.randomUUID());
  await cs.sweep();
  assert.equal(be.st.spaceComments.length, 2, 'setup: the two company comments did not go');
  const [oddRemote, bothRemote] = be.st.spaceComments.map((c) => c.id);
  be.st.mode.postRemoved = { [oddRemote]: 'moderator', [bothRemote]: 'author' };
  be.st.mode.removedComments = [bothRemote];
  be.st.mode.alsoListed = [oddRemote];   // the unknown reason's comment stays under "comments" too, so only the reason decides
  forgetCommentLook();
  const before = commentAsks();
  await cs.sweep();
  assert.equal(commentAsks(), before + 1, 'CONTROL: the space was not asked, so this test saw nothing');
  assert.equal(commentState('dana', odd.id), 'sent', 'a reason other than admin or author was read');
  assert.equal(commentState('dana', both.id), 'removed_by_company_admin', 'a comment the admin removed was worded as only its post being gone');
});

test('#10103 follow-up 1: a comment merely missing from the list is not called removed, and the look keeps its interval', async () => {
  await on();
  companyOn();
  const r = companyComment('dana', crypto.randomUUID());
  await cs.sweep();
  const real = be.st.spaceComments.splice(0, 1);
  forgetCommentLook();
  const before = commentAsks();
  await cs.sweep();
  assert.equal(commentAsks(), before + 1, 'CONTROL: the space was not asked, so this test saw nothing');
  assert.equal(commentState('dana', r.id), 'sent', 'absence was read as a removal');
  await cs.sweep();
  assert.equal(commentAsks(), before + 1, 'asked again inside the interval');
  be.st.spaceComments.push(...real);
});
