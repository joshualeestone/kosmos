'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#11209, the Windows twin of cli.roomsince-11209.test.js and cli.roomread-byid-8616.test.js: the Windows CLI gains
   `kosmos room --post <post-id>` and `--since <post-id>|<date>` (it had neither, so `--since` was taken as a second
   project and the agent was told "kosmos room reads one project at a time"), and names an unknown option. Driven through
   the CLI's own main() with an injected fetch, as tools.windows-kosmos-cli-gaps-4891 does. */
const test = require('node:test');
const assert = require('node:assert/strict');
const cli = require('./tools/windows/kosmos-cli');
const realHook = require('./engine/kosmos-report-hook');
const hookStub = { resolveUrl: () => 'http://127.0.0.1:1', readBoardToken: () => 'BOARD11209', agentToken: realHook.agentToken };

const AGENT = 'cd'.repeat(16);
async function run(argv, answer) {
  const calls = []; const out = []; const err = [];
  const code = await cli.main(argv, {
    env: { KOSMOS_AGENT_TOKEN: AGENT },
    hook: hookStub,
    out: (s) => out.push(s), err: (s) => err.push(s),
    fetch: async (url, init) => {
      calls.push({ route: url.replace('http://127.0.0.1:1', ''), method: init.method });
      const a = answer(url);
      return { status: a.status || 200, text: async () => a.body };
    },
  });
  return { code, calls, out: out.join('\n'), err: err.join('\n') };
}
const KNOWS = () => ({ body: 'Read by id: post m42:\n01:18  [m42] posterseat: hello\n' });

test('kosmos#11209 Windows: --post and --since (= forms, a bracketed id, a date) reach the board as &post= / &since=', async () => {
  for (const [argv, route] of [
    [['room', 'proj', '--post', 'm42'], '/api/project/proj/room?as=text&post=m42'],
    [['room', '--post=[m42]', 'proj'], '/api/project/proj/room?as=text&post=m42'],
    [['room', 'proj', '--since', 'm7', '-n', '5'], '/api/project/proj/room?as=text&n=5&since=m7'],
    [['room', 'proj', '--since', '2026-12-10'], '/api/project/proj/room?as=text&since=2026-12-10'],
    [['room', '--since=2026-12-10', 'proj'], '/api/project/proj/room?as=text&since=2026-12-10'],
  ]) {
    const r = await run(argv, KNOWS);
    assert.equal(r.code, 0, argv.join(' ') + ': ' + r.err);
    assert.deepEqual(r.calls.map((c) => c.route), [route], argv.join(' '));
    assert.equal(r.err, '', argv.join(' ') + ': a board that knows it was warned about: ' + r.err);
  }
});

test('kosmos#11209 Windows: a malformed id or date, both flags, a repeat, --post with -n, or with --unanswered, is refused before any request', async () => {
  for (const argv of [
    ['room', 'proj', '--post', '42'], ['room', 'proj', '--post', 'm0'], ['room', 'proj', '--post'], ['room', 'proj', '--post', '2026-12-10'],
    ['room', 'proj', '--since', '12/10/2026'], ['room', 'proj', '--since', '2026-12-1'],
    ['room', 'proj', '--post', 'm1', '--since', 'm2'], ['room', 'proj', '--post', 'm1', '-n', '3'],
    ['room', 'proj', '--since', 'm1', '--unanswered'], ['room', 'proj', '--post', 'm12345678901234'],
  ]) {
    const r = await run(argv, KNOWS);
    assert.equal(r.code, 2, argv.join(' ') + ' was not refused: ' + r.out + r.err);
    assert.deepEqual(r.calls, [], argv.join(' ') + ' reached the board');
  }
  const twice = await run(['room', 'proj', '--since', 'm1', '--since=m2'], KNOWS);
  assert.equal(twice.code, 2);
  assert.match(twice.err, /Give --since once/);
  const date = await run(['room', 'proj', '--since', 'yesterday'], KNOWS);
  assert.equal(date.err, '--since takes a post id, like m42 (the id in brackets before each post in kosmos room), or a date, like 2026-12-10.');
});

test('kosmos#11209 Windows: an older board that ignored the flag is said; a plain read is not (control)', async () => {
  const old = await run(['room', 'proj', '--since', 'm7'], () => ({ body: 'the room\n' }));
  assert.equal(old.code, 0);
  assert.match(old.err, /does not know --since yet/);
  const plain = await run(['room', 'proj'], () => ({ body: 'the room\n' }));
  assert.equal(plain.err, '', 'CONTROL: a plain read was warned about');
});

test('kosmos#11209 Windows: an unknown option is named, on either side of the project; two plain words still say one project (control)', async () => {
  for (const [argv, word] of [[['room', 'proj', '--sincee', 'x'], '--sincee'], [['room', '--from', 'proj'], '--from']]) {
    const r = await run(argv, KNOWS);
    assert.equal(r.code, 2, argv.join(' ') + ': ' + r.err);
    assert.ok(r.err.startsWith(word + ' is not an option of kosmos room, so nothing was done.'), argv.join(' ') + ': ' + r.err);
    assert.doesNotMatch(r.err, /reads one project at a time/, argv.join(' '));
    assert.deepEqual(r.calls, [], argv.join(' ') + ' reached the board');
  }
  const two = await run(['room', 'proj', 'other'], KNOWS);
  assert.equal(two.code, 2);
  assert.equal(two.err, 'kosmos room reads one project at a time.', 'CONTROL: two plain words are no longer two projects');
  // A project id that starts with one "-" is still a project (tools.windows-kosmos-cli-gaps-4891 review 2).
  const dash = await run(['room', '-drafts'], KNOWS);
  assert.equal(dash.code, 0, dash.err);
  assert.deepEqual(dash.calls.map((c) => c.route), ['/api/project/-drafts/room?as=text']);
});
