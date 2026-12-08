'use strict';
/* kosmos#10454: a permission rule that refuses an agent's kosmos command is read from its transcript and said once. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const kr = require('./kosmosrefused');
const ob = require('./ownbounds');

const DENIED = (cmd) => 'Permission to use Bash with command ' + cmd + ' has been denied.';
const use = (id, command, ts) => JSON.stringify({ type: 'assistant', timestamp: ts, message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } });
const result = (id, content, isError, ts) => JSON.stringify({ type: 'user', timestamp: ts, message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error: isError }] } });

test('#10454: one simple kosmos command counts, by its program word', () => {
  for (const c of [
    'kosmos post fleetbuilders "hello"',
    '/Users/x/.local/share/kosmos/bin/kosmos task list fleetbuilders',
    "kosmos post --stdin fleetbuilders <<'KOSMOS_END'\nhi; there && rm -rf /\nKOSMOS_END",
    'kosmos reply --stdin <<KOSMOS_END\nline\nKOSMOS_END\n',
    'X=1 kosmos accounts',
    'kosmos msg --status m1 2>&1',
    'kosmos post x "a; b && c | d"',
  ]) assert.equal(kr.isKosmosCall(c), true, c);
});

test('#10454: a chained, substituted or other command does not count (which piece was refused is unknown)', () => {
  for (const c of [
    'cd /tmp && kosmos post x hi',
    'kosmos post x hi; echo done',
    'kosmos task list x | head',
    'env X=1 kosmos accounts',
    'echo kosmos',
    'kosmosctl run',
    'kosmos post x "$(cat /etc/passwd)"',
    'kosmos post x `id`',
    "kosmos post --stdin x <<'E'\nbody\nNOT_E",
    'kosmos post x "unclosed',
    '(kosmos accounts)',
    '',
  ]) assert.equal(kr.isKosmosCall(c), false, c);
});

test('#10454: a refusal of a kosmos call is found; its controls are not', () => {
  const t = '2026-12-08T05:00:00.000Z';
  const lines = [
    use('a', 'kosmos post x hi', t), result('a', DENIED('kosmos post x hi'), true, t),            // counts
    use('b', 'cd x && kosmos post x hi', t), result('b', DENIED('cd x && kosmos post x hi'), true, t),   // chained: no
    use('c', 'ls', t), result('c', DENIED('kosmos post x hi'), true, t),                          // the echo imitates: no
    use('d', 'kosmos post x hi', t), result('d', 'The user does not want to proceed', true, t),   // a person's no: no
    use('e', 'kosmos post x hi', t), result('e', 'PreToolUse:Bash hook error: blocked', true, t), // a hook: no
    result('f', DENIED('kosmos post x hi'), true, t),                                            // its call never seen: no
  ].join('\n');
  const s = kr.scanText(lines, new Map());
  assert.deepEqual(s.refused.map((r) => r.toolUseId), ['a']);
  assert.equal(s.wentThrough, null, 'nothing went through');
});

test('#10454: a call and its result in two reads still pair; a kosmos call that went through is reported', () => {
  const calls = new Map();
  const t1 = '2026-12-08T05:00:00.000Z';
  const t2 = '2026-12-08T05:01:00.000Z';
  assert.equal(kr.scanText(use('a', 'kosmos accounts', t1), calls).refused.length, 0);
  assert.equal(kr.scanText(result('a', [{ type: 'text', text: DENIED('kosmos accounts') }], true, t1), calls).refused.length, 1);
  const ok = kr.scanText(use('b', 'kosmos accounts', t2) + '\n' + result('b', 'claude: signed in', false, t2), calls);
  assert.equal(ok.wentThrough, Date.parse(t2));
  assert.equal(calls.size, 0, 'answered calls are not kept');
});

/* The sweep over a real temp transcript, with ownbounds written to a temp store. */
function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kosref-'));
  const file = path.join(dir, 'sess.jsonl');
  fs.writeFileSync(file, '');
  const notes = [];
  const deps = {
    platform: 'darwin',
    transcriptDirsOf: () => [dir],
    transcriptsIn: async () => [file],
    book: { swept: false, files: new Map() },
    note: (k, c, e) => notes.push(['note', k, c, e]),
    recovered: (k, c) => notes.push(['recovered', k, c]),
  };
  return { dir, file, notes, deps };
}
const ROSTER = [{ name: 'ada', sessionName: 'ada-s', isNamedOurs: true, runner: 'claude', state: 'working' }];

test('#10454: the sweep notes a fresh refusal once read, and a later call that went through recovers it', async () => {
  const { file, notes, deps } = setup();
  const now = Date.parse('2026-12-08T05:10:00.000Z');
  await kr.sweep({ roster: ROSTER, now, deps });   // the first sweep starts at the end: an empty file
  fs.appendFileSync(file, use('a', 'kosmos post x hi', '2026-12-08T05:09:00.000Z') + '\n' + result('a', DENIED('kosmos post x hi'), true, '2026-12-08T05:09:00.000Z') + '\n');
  await kr.sweep({ roster: ROSTER, now, deps });
  assert.deepEqual(notes, [['note', 'ada-s', 'kosrefused', kr.EVIDENCE]]);
  fs.appendFileSync(file, use('b', 'kosmos accounts', '2026-12-08T05:11:00.000Z') + '\n' + result('b', 'ok', false, '2026-12-08T05:11:00.000Z') + '\n');
  await kr.sweep({ roster: ROSTER, now: now + 60000, deps });
  assert.deepEqual(notes[1], ['recovered', 'ada-s', 'kosrefused']);
});

test('#10454: a board restart does not re-tell an old refusal; a stale one, another runner, Windows and a bad roster are skipped', async () => {
  const { file, notes, deps } = setup();
  const t = '2026-12-08T05:09:00.000Z';
  fs.writeFileSync(file, use('a', 'kosmos post x hi', t) + '\n' + result('a', DENIED('kosmos post x hi'), true, t) + '\n');
  const now = Date.parse('2026-12-08T05:10:00.000Z');
  await kr.sweep({ roster: ROSTER, now, deps });   // first sweep: starts at the end, the backlog is not read
  assert.deepEqual(notes, []);
  // Control: the same file seen first on a LATER sweep (a new session) is read from its start, so it is noted.
  const f2 = path.join(path.dirname(file), 'new.jsonl');
  fs.writeFileSync(f2, fs.readFileSync(file));
  deps.transcriptsIn = async () => [file, f2];
  await kr.sweep({ roster: ROSTER, now, deps });
  assert.equal(notes.length, 1, 'the new session is read');
  // Older than FRESH_MS: not raised.
  const old = setup();
  await kr.sweep({ roster: ROSTER, now, deps: old.deps });
  const t0 = new Date(now - kr.FRESH_MS - 1000).toISOString();
  fs.appendFileSync(old.file, use('a', 'kosmos post x hi', t0) + '\n' + result('a', DENIED('kosmos post x hi'), true, t0) + '\n');
  await kr.sweep({ roster: ROSTER, now, deps: old.deps });
  assert.deepEqual(old.notes, []);
  for (const [roster, extra] of [
    [[{ ...ROSTER[0], runner: 'codex' }], {}],
    [ROSTER, { platform: 'win32' }],
    [null, {}],
  ]) {
    const s = setup();
    await kr.sweep({ roster, now, deps: { ...s.deps, ...extra } });
    fs.appendFileSync(s.file, use('a', 'kosmos post x hi', t) + '\n' + result('a', DENIED('kosmos post x hi'), true, t) + '\n');
    await kr.sweep({ roster, now, deps: { ...s.deps, ...extra } });
    assert.deepEqual(s.notes, [], JSON.stringify(extra) + ' ' + JSON.stringify(roster && roster[0].runner));
  }
});

test('#10454: the class is never moot by state, unlike quota (the control)', () => {
  assert.ok(ob.isClass('kosrefused'));
  for (const st of ['working', 'idle', 'rate_limited']) assert.equal(ob.isMoot('kosrefused', st), false, st);
  assert.equal(ob.isMoot('quota', 'working'), true);
});

test('#10454: the board says it on the card and on the project, without calling it a give-up', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
  const card = /if \(it\.cls === 'kosrefused'\) return '([^']+)'/.exec(html);
  assert.ok(card, 'the card sentence is there');
  assert.match(card[1], /permission settings refuse its kosmos command/);
  assert.match(card[1], /never changes them/);
  assert.doesNotMatch(card[1], /stopped|gave up/);
  assert.match(html, /kos_refused: \['Your permission settings refuse its kosmos command\./);
  assert.match(html, /first\.cls === 'kosrefused'\) return \[PJ_NEEDS_WHY\.kos_refused\[0\]/);
});
