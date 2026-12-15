'use strict';
require('./test-support/tmpscope');
/**
 * kosmos#10591 slice 3: the Windows agent's `kosmos msg` (tools/windows/kosmos-cli.js) sends one message to several
 * agents (names joined by commas) and corrections (--corrects <id>), as install/kosmos does. No board is needed: fetch
 * is injected, as in tools.windows-kosmos-cli-570.test.js.
 *
 *   node --test tools.windows-kosmos-cli-group-10591.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const cli = require('./tools/windows/kosmos-cli');

const AGENT = 'ab'.repeat(32);
const BOARD = 'cd'.repeat(32);
const hookStub = { resolveUrl: () => 'http://127.0.0.1:1', readBoardToken: () => BOARD, agentToken: (env) => (/^[0-9a-f]+$/.test(env.KOSMOS_AGENT_TOKEN || '') ? env.KOSMOS_AGENT_TOKEN : null) };
const ENV = { KOSMOS_AGENT_TOKEN: AGENT, KOSMOS_RETRY_PAUSE_MS: '0' };

async function run(argv, answer, env, readStdin) {
  const calls = [];
  const out = [];
  const err = [];
  const code = await cli.main(argv, {
    env: env || ENV,
    hook: hookStub,
    readStdin,
    driveInfo: () => ({ kind: 'local', share: null }),
    out: (s) => out.push(s),
    err: (s) => err.push(s),
    fetch: async (url, init) => {
      const route = url.replace('http://127.0.0.1:1', '');
      calls.push({ route, body: init.body === undefined ? undefined : JSON.parse(init.body) });
      const a = answer ? answer(route, init) : { status: 200, body: {} };
      const text = typeof a.body === 'string' ? a.body : JSON.stringify(a.body);
      return { status: a.status || 200, text: async () => text };
    },
  });
  return { code, calls, out: out.join('\n'), err: err.join('\n') };
}
const group = (outcome, report, id = 'm40') => () => ({ body: { group: { id, at: '2026-12-09T15:00:00.000Z', results: [], outcome, report } } });
const hangUp = () => { const e = new Error('socket hang up'); e.code = 'ECONNRESET'; throw e; };

test('kosmos#10591 slice 3: names joined by commas go as a list, and each agent\'s line is printed', async () => {
  const r = await run(['msg', 'mara, raph,,april', 'the release is held'], group('all', 'mara: placed (m41)\nraph: placed (m42)\napril: placed (m43)'));
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(r.calls[0].body.to, ['mara', 'raph', 'april']);
  assert.match(r.out, /^One message, m40, to mara, raph,,april:\n  mara: placed \(m41\)\n  raph: placed \(m42\)\n  april: placed \(m43\)\nkosmos msg --status m40 says later how each agent took it\.$/);
});

test('kosmos#10591 slice 3 control: one name, or one name with a stray comma, goes as one name', async () => {
  for (const to of ['mara', 'mara,']) {
    const r = await run(['msg', to, 'hi'], () => ({ body: { delivery: { state: 'placed', id: 'm9' } } }));
    assert.equal(r.code, 0, r.err);
    assert.equal(r.calls[0].body.to, 'mara');
  }
});

test('kosmos#10591 slice 3: the exit code follows the outcome: some 1, maybe 3 (do not send again), none 1', async () => {
  const some = await run(['msg', 'mara,raph', 'x'], group('some', 'mara: placed (m41)\nraph: not delivered: busy'));
  assert.equal(some.code, 1);
  // No send id here (no installed home), so sending the same command again would be a new group.
  assert.doesNotMatch(some.err, /Sending the same command again is safe/);
  assert.match(some.err, /Send it to an agent whose line says not delivered on its own/);
  const maybe = await run(['msg', 'mara,raph', 'x'], group('maybe', 'mara: not confirmed (m41)\nraph: placed (m42)'));
  assert.equal(maybe.code, 3);
  assert.match(maybe.err, /Do not send the same command again/);
  const none = await run(['msg', 'mara,raph', 'x'], group('none', 'mara: not delivered: gone\nraph: not delivered: gone'));
  assert.equal(none.code, 1);
  assert.doesNotMatch(none.out, /--status/, 'pointed at --status with no copy recorded');
});

test('kosmos#10591 slice 3: the board refusing the set is said in its words, and a list with --in-reply-to is refused here', async () => {
  const refused = await run(['msg', 'mara,raph', 'x'], () => ({ body: { group: { refused: 'none of those names is one of your agents, so nothing was sent' } } }));
  assert.equal(refused.code, 1);
  assert.match(refused.err, /^Nothing was sent: none of those names is one of your agents, so nothing was sent\.$/);
  const answer = await run(['msg', '--in-reply-to', 'm3', 'mara,raph', 'x'], group('all', ''));
  assert.equal(answer.code, 2);
  assert.match(answer.err, /give one name, not a list/);
  assert.equal(answer.calls.length, 0);
});

test('kosmos#10591 slice 3: an older board that reads the list as one name gets a hint that it may be older', async () => {
  const older = () => ({ body: { delivery: { state: 'could_not', because: 'Kosmos cannot see an agent by exactly this name' } } });
  const r = await run(['msg', 'mara,raph', 'x'], older);
  assert.match(r.err, /may be older than one message to several agents/);
  const one = await run(['msg', 'mara', 'x'], older);
  assert.doesNotMatch(one.err, /may be older/, 'CONTROL: one name is not told the board may be older');
});

test('kosmos#10591 slice 3: --corrects sends the id and the words, and no agent', async () => {
  const r = await run(['msg', '--no-reply', '--corrects', 'm40', 'the release is at 4pm'], group('all', 'mara: placed (m51)\nraph: placed (m52)', 'm50'));
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(r.calls[0].body, { corrects: 'm40', text: 'the release is at 4pm', from_pane: '', reply_expected: false });
  assert.match(r.out, /^One message, m50, to whoever m40 went to:/);
  const one = await run(['msg', '--corrects=m9', 'meet at 4'], () => ({ body: { delivery: { state: 'placed', id: 'm12' } } }));
  assert.match(one.out, /^Placed with whoever m9 went to\./);
});

test('kosmos#10591 slice 3: --corrects refuses a bad or empty id, --in-reply-to beside it, and a late flag, sending nothing', async () => {
  for (const argv of [['msg', '--corrects', 'yesterday', 'x'], ['msg', '--corrects', '', 'mara', 'x'], ['msg', '--corrects='], ['msg', '--corrects']]) {
    const r = await run(argv, group('all', ''));
    assert.equal(r.code, 2, argv.join(' '));
    assert.match(r.err, /--corrects needs a message id, like m12/);
    assert.equal(r.calls.length, 0);
  }
  const both = await run(['msg', '--in-reply-to', 'm3', '--corrects', 'm40', 'x'], group('all', ''));
  assert.equal(both.code, 2);
  assert.match(both.err, /cannot also answer one/);
  const late = await run(['msg', 'mara', 'x', '--corrects', 'm40'], group('all', ''));
  assert.equal(late.code, 2);
  assert.equal(late.calls.length, 0);
});

test('kosmos#10591 slice 3: a timed-out list with no send id is still said to be slow', async () => {
  const r = await run(['msg', 'mara,raph', 'held'], () => { const e = new Error('t'); e.name = 'TimeoutError'; throw e; });
  assert.equal(r.code, 3);
  assert.match(r.err, /Kosmos was slow to answer and we stopped waiting/);
  const timeout = () => { const e = new Error('t'); e.name = 'TimeoutError'; throw e; };
  const piped = await run(['msg', '--stdin', 'mara,raph'], timeout, ENV, async () => ({ text: 'held', ended: true }));
  assert.match(piped.err, /may not have been sent; a copy is saved at/, 'a piped list that timed out kept no copy');
});

test('kosmos#10591 slice 3: a list or a correction with no send id is not asked again when the line drops; one name is', async () => {
  for (const argv of [['msg', 'mara,raph', 'held'], ['msg', '--corrects', 'm40', 'held']]) {
    const r = await run(argv, hangUp);
    assert.equal(r.calls.length, 1, argv.join(' '));
    assert.equal(r.code, 3);
    assert.match(r.err, /Kosmos did not answer, and it is not asked again/);
    assert.doesNotMatch(r.err, /slow to answer/, 'a dropped line was called slow');
  }
  const one = await run(['msg', 'mara', 'held'], hangUp);
  assert.equal(one.calls.length, 2, 'CONTROL: a message to one agent is asked once more');
});

test('kosmos#10591 slice 3: a list with a send id is asked again, and a dropped one prints the send id --status takes', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-wingroup-10591-'));
  fs.mkdirSync(path.join(home, 'app'));
  const r = await run(['msg', 'mara,raph', 'held'], hangUp, { ...ENV, KOSMOS_HOME: home });
  assert.equal(r.calls.length, 2);
  assert.equal(r.code, 3);
  const sid = r.calls[0].body.send_id;
  assert.match(sid, /^[0-9a-f]{32}$/);
  assert.match(r.err, new RegExp('Its send id is ' + sid + ': kosmos msg --status ' + sid + ' says which agents it reached\\.'));
});

test('kosmos#10591 slice 3: on a board serving another Kosmos, a list or a correction is not kept for later', async () => {
  for (const argv of [['msg', 'mara,raph', 'x'], ['msg', '--corrects', 'm40', 'x']]) {
    const r = await run(argv, () => ({ status: 421, body: { wrongWorld: true } }));
    assert.equal(r.code, 1, argv.join(' '));
    assert.match(r.err, /is not kept for later/);
  }
});

test('kosmos#10591 slice 3: --status on a group prints the board\'s lines, one per copy', async () => {
  const sentence = 'm40 went to 2 agents, one copy each with its own id:\nmara (m41): read it\nraph (m42): not read yet';
  const r = await run(['msg', '--status', 'm40'], () => ({ body: { found: true, group: true, sentence } }));
  assert.equal(r.code, 0);
  assert.equal(r.out, sentence);
});

test('kosmos#10591 slice 3: a group answered some or maybe keeps its send id, so the same command again is the same group; all forgets it', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-wingroup-keep-10591-'));
  fs.mkdirSync(path.join(home, 'app'));
  const env = { ...ENV, KOSMOS_HOME: home };
  const kept = () => fs.readdirSync(path.join(home, 'state', 'msg-pending')).filter((f) => !f.includes('.'));
  const some = await run(['msg', 'mara,raph', 'x'], group('some', 'mara: placed (m41)\nraph: not delivered: busy'), env);
  assert.match(some.err, /Sending the same command again is safe/);
  assert.equal(kept().length, 1, 'the send id of a group answered some was dropped');
  const again = await run(['msg', 'mara,raph', 'x'], group('all', 'mara: placed (m41)\nraph: placed (m43)'), env);
  assert.equal(again.calls[0].body.send_id, some.calls[0].body.send_id, 'the same command again carried a new send id');
  assert.equal(kept().length, 0, 'CONTROL: a group answered all forgets its send id');
  await run(['msg', 'mara,raph', 'y'], group('maybe', 'mara: not confirmed (m51)\nraph: placed (m52)'), env);
  assert.equal(kept().length, 1, 'the send id of a group answered maybe was dropped');
});

test('kosmos#10591 slice 3: a piped list whose line drops with no send id keeps a copy of the message', async () => {
  const r = await run(['msg', '--stdin', 'mara,raph'], hangUp, ENV, async () => ({ text: 'the release is held', ended: true }));
  assert.equal(r.code, 3);
  const m = /a copy is saved at (\S+message\.txt)/.exec(r.err);
  assert.ok(m, r.err);
  assert.equal(fs.readFileSync(m[1], 'utf8'), 'the release is held');
});

test('kosmos#10591 slice 3: kosmos msg --help shows the comma list, --status and --corrects, as the Mac does', () => {
  const help = cli.helpFor('msg');
  assert.match(help, /<agent>\[,<agent>\.\.\.\]/);
  assert.match(help, /kosmos msg --status <id>/);
  assert.match(help, /--corrects <id>/);
  assert.doesNotMatch(cli.helpFor('post'), /kosmos msg (--status|\[--no-reply\] --corrects) <id>/, 'CONTROL: another verb does not get the msg lines');
});

test('kosmos#10591 slice 3: a late flag on a correction says it goes before the words, not before an agent name', async () => {
  const r = await run(['msg', '--corrects', 'm40', 'x', '--no-reply'], group('all', ''));
  assert.equal(r.code, 2);
  assert.match(r.err, /--no-reply must come before the words: kosmos msg \[--no-reply\] --corrects <id>/);
  const plain = await run(['msg', 'mara', 'x', '--no-reply'], group('all', ''));
  assert.match(plain.err, /must come before the agent name/, 'CONTROL: a message to an agent still names the agent');
});
