'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10651: the Windows twin of `kosmos claim <project> m3,m4,m5` (tools/windows/kosmos-cli.js verbClaim), against a
 * scripted board. Same words and exit codes as install/kosmos _claim_many (cli.claim-many-10651.test.js).
 *
 *   node --test tools.windows-kosmos-cli-claim-many-10651.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const cli = require('./tools/windows/kosmos-cli');

const AGENT = 'ab'.repeat(32);
const BOARD = 'cd'.repeat(32);
const hookStub = { resolveUrl: () => 'http://127.0.0.1:1', readBoardToken: () => BOARD, agentToken: (env) => (/^[0-9a-f]+$/.test(env.KOSMOS_AGENT_TOKEN || '') ? env.KOSMOS_AGENT_TOKEN : null) };

/* Run one command against a scripted board. `answer(route, init)` returns
   { status, body } (an object is sent as JSON) or throws to simulate a failure. */
async function run(argv, answer, env, readStdin) {
  const calls = [];
  const out = [];
  const err = [];
  const code = await cli.main(argv, {
    env: env || { KOSMOS_AGENT_TOKEN: AGENT },
    hook: hookStub,
    readStdin,
    out: (s) => out.push(s),
    err: (s) => err.push(s),
    fetch: async (url, init) => {
      const route = url.replace('http://127.0.0.1:1', '');
      calls.push({ route, method: init.method, headers: init.headers, body: init.body === undefined ? undefined : JSON.parse(init.body) });
      const a = answer ? answer(route, init) : { status: 200, body: {} };
      const text = typeof a.body === 'string' ? a.body : JSON.stringify(a.body);
      return { status: a.status || 200, text: async () => text };
    },
  });
  return { code, calls, out: out.join('\n'), err: err.join('\n') };
}

const WON = { ok: true, op: 'add', emoji: '\u{1F64B}' };
const HELD = { ok: false, claimedBy: 'ann', because: 'ann claimed that post 3 minutes ago, so do not post that you are taking it' };
const ofCall = (init) => JSON.parse(init.body).of;
const reacts = (r) => r.calls.filter((c) => c.route === '/api/react');
const all = (r) => r.out + '\n' + r.err;

test('kosmos#10651: three posts claimed in one command, each in turn, and how to answer them in one post', async () => {
  const r = await run(['claim', 'launch', 'm3,m4,m5'], () => ({ body: WON }));
  assert.deepEqual(reacts(r).map((c) => [c.body.of, c.body.claim]), [['m3', 'claim'], ['m4', 'claim'], ['m5', 'claim']]);
  for (const id of ['m3', 'm4', 'm5']) assert.ok(r.out.includes('[' + id + '] Claimed: that post is yours'), r.out);
  assert.ok(r.out.includes('kosmos post --in-reply-to m3,m4,m5 launch'), r.out);
  assert.equal(r.code, 0);
});

test('kosmos#10651: a post someone else holds does not stop the others; it is named, and the exit is 4', async () => {
  const r = await run(['claim', 'launch', 'm3,m4,m5'], (route, init) => ({ body: ofCall(init) === 'm4' ? HELD : WON }));
  assert.deepEqual(reacts(r).map((c) => c.body.of), ['m3', 'm4', 'm5']);
  assert.ok(all(r).includes('[m4] Not claimed: ann claimed that post'), all(r));
  assert.ok(r.out.includes('Yours: m3,m5. Not claimed: m4.'), r.out);
  assert.ok(r.out.includes('--in-reply-to m3,m5 launch'), r.out);
  assert.equal(r.code, 4);
});

test('kosmos#10651: --say claims every post first, then posts once; none won posts nothing', async () => {
  const r = await run(['claim', 'launch', 'm3,m4,m5', '--say', 'Taking', 'the', 'two.'], (route, init) => (route === '/api/react' ? { body: ofCall(init) === 'm4' ? HELD : WON } : { body: { delivery: { state: 'placed', outcomes: {} } } }));
  assert.deepEqual(r.calls.map((c) => c.route === '/api/react' ? 'react' : 'post'), ['react', 'react', 'react', 'post'], JSON.stringify(r.calls.map((c) => c.route)));
  assert.ok(JSON.stringify(r.calls[3].body).includes('Taking the two.'), JSON.stringify(r.calls[3].body));
  assert.ok(r.out.includes('What you will say was posted, for m3,m5. Do not run this command again: claim m4 with kosmos claim launch m4, without --say.'), r.out);
  assert.ok(!all(r).includes('Say in the room what you are doing with it'), all(r));
  assert.equal(r.code, 0);
  const none = await run(['claim', 'launch', 'm3,m4', '--say', 'Taking.'], () => ({ body: HELD }));
  assert.equal(none.calls.filter((c) => c.route !== '/api/react').length, 0, 'it posted with nothing won');
  assert.ok(none.out.includes('None of those posts is yours, so nothing was posted.'), none.out);
  assert.equal(none.code, 4);
});

test('kosmos#10651: --status and --release go to every post', async () => {
  const s = await run(['claim', 'launch', 'm3,m4', '--status'], () => ({ body: { ok: true, op: 'status' } }));
  assert.deepEqual(reacts(s).map((c) => [c.body.of, c.body.claim]), [['m3', 'status'], ['m4', 'status']]);
  assert.ok(s.out.includes('[m3] Nobody holds that post.'), s.out);
  assert.equal(s.code, 0);
  const g = await run(['claim', 'launch', 'm3,m4', '--release'], () => ({ body: { ok: true, op: 'remove' } }));
  assert.deepEqual(reacts(g).map((c) => [c.body.of, c.body.claim]), [['m3', 'release'], ['m4', 'release']]);
  assert.equal(g.code, 0);
});

test('kosmos#10651: a list that is not post ids claims nothing; a repeated id is claimed once; more than 20 is refused', async () => {
  for (const bad of ['m3,x4', 'm3,,m4', 'm3,', ',m3', 'm3,*', 'm3,m4\nm5']) {
    const r = await run(['claim', 'launch', bad], () => ({ body: WON }));
    assert.equal(r.code, 2, bad);
    assert.ok(r.err.includes('like m12,m13,m14. Nothing was claimed.'), bad + ': ' + r.err);
    assert.equal(r.calls.length, 0, bad + ' claimed something');
  }
  const twice = await run(['claim', 'launch', 'm3,m3,m4'], () => ({ body: WON }));
  assert.deepEqual(reacts(twice).map((c) => c.body.of), ['m3', 'm4']);
  const over = await run(['claim', 'launch', Array.from({ length: 21 }, (_, i) => 'm' + (i + 1)).join(',')], () => ({ body: WON }));
  assert.equal(over.code, 2);
  assert.equal(over.calls.length, 0);
});

test('kosmos#10651 CONTROL: one post id claims as before, with no [mN] marks and no answer line', async () => {
  const r = await run(['claim', 'launch', 'm3'], () => ({ body: WON }));
  assert.equal(r.out, 'Claimed: that post is yours, and the room shows it. Say in the room what you are doing with it.');
  assert.equal(r.code, 0);
});

test('kosmos#10651: a board that cannot be reached mid-run is said against the post it was for', async () => {
  const r = await run(['claim', 'launch', 'm3,m4'], (route, init) => { if (ofCall(init) === 'm4') throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }); return { body: WON }; });
  assert.ok(r.out.includes('[m3] Claimed: that post is yours'), r.out);
  const m4 = r.err.split('\n').filter((l) => l.trim());
  assert.ok(m4.length > 0 && m4.every((l) => l.startsWith('[m4] ')), 'a line about m4 is not marked with it: ' + r.err);
  assert.equal(r.code, 1);
});

test('kosmos#10651 review 2: a real failure beside a refusal that is someone else\'s exits with the failure, not 4', async () => {
  const r = await run(['claim', 'launch', 'm3,m4,m5'], (route, init) => { const of = ofCall(init); return of === 'm3' ? { body: HELD } : of === 'm4' ? { status: 400, body: { error: 'that post is not in this project' } } : { body: WON }; });
  assert.deepEqual(reacts(r).map((c) => c.body.of), ['m3', 'm4', 'm5']);
  assert.notEqual(r.code, 0);
  assert.notEqual(r.code, 4, all(r));
});

test('kosmos#10651 review 2: --say with every post won says it was posted, and exits 0', async () => {
  const r = await run(['claim', 'launch', 'm3,m4', '--say', 'Taking', 'both.'], (route, init) => (route === '/api/react' ? { body: ofCall(init) === 'm4' ? { ok: true, op: 'already' } : WON } : { body: { delivery: { state: 'placed', outcomes: {} } } }));
  assert.equal(r.calls.filter((c) => c.route !== '/api/react').length, 1);
  assert.ok(r.out.includes('[m4] That post is already yours.'), r.out);
  assert.ok(r.out.trim().endsWith('What you will say was posted.'), r.out);
  assert.equal(r.code, 0);
});
