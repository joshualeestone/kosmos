'use strict';
/* kosmos#10454: a permission rule that refuses an agent's kosmos command is read from its transcript and said once. */
require('../test-support/tmpscope');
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
    'KOSMOS_X=1 kosmos accounts',
    'kosmos msg --status m1 2>&1',
    'kosmos post x "a; b && c | d"',
    'kosmos post x hi &>/dev/null',                                             // review 1
    "kosmos post --stdin x <<'KOSMOS_END' >/dev/null\nbody\nKOSMOS_END",       // measured on this Mac's refusals
    "kosmos post --stdin x <<'E' 2>&1\nbody\nE",
  ]) assert.notEqual(kr.kosmosCallOf(c), null, c);
  assert.equal(kr.kosmosCallOf('kosmos task list x'), 'task list');
  assert.equal(kr.kosmosCallOf('kosmos --stdin post x'), 'post');
  assert.equal(kr.kosmosCallOf('kosmos --help'), '');
  assert.equal(kr.kosmosCallOf('cd x && kosmos post'), null);
});

test('#10454: a chained, substituted or other command does not count (which piece was refused is unknown)', () => {
  for (const c of [
    'cd /tmp && kosmos post x hi',
    'kosmos post x hi; echo done',
    'kosmos task list x | head | sh',   // review 4: a pipe into filters only is read; this one runs a shell
    'env X=1 kosmos accounts',
    'echo kosmos',
    'kosmosctl run',
    'kosmos post x "$(cat /etc/passwd)"',
    'kosmos post x `id`',
    "kosmos post --stdin x <<'E'\nbody\nNOT_E",
    'kosmos post x "unclosed',
    '(kosmos accounts)',
    '',
  ]) assert.equal(kr.kosmosCallOf(c), null, c);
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
  assert.deepEqual(s.through, [], 'nothing went through');
  assert.equal(s.refused[0].sub, 'post');
});

test('#10454: a call and its result in two reads still pair; a kosmos call that went through is reported', () => {
  const calls = new Map();
  const t1 = '2026-12-08T05:00:00.000Z';
  const t2 = '2026-12-08T05:01:00.000Z';
  assert.equal(kr.scanText(use('a', 'kosmos accounts', t1), calls).refused.length, 0);
  assert.equal(kr.scanText(result('a', [{ type: 'text', text: DENIED('kosmos accounts') }], true, t1), calls).refused.length, 1);
  const ok = kr.scanText(use('b', 'kosmos accounts', t2) + '\n' + result('b', 'claude: signed in', false, t2), calls);
  assert.deepEqual(ok.through, [{ at: Date.parse(t2), sub: 'accounts' }]);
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
    book: { swept: false, files: new Map(), agents: new Map() },
    note: (k, c, e) => notes.push(['note', k, c, e]),
    recovered: (k, c) => notes.push(['recovered', k, c]),
  };
  return { dir, file, notes, deps };
}
const ROSTER = [{ key: 'ada-s', name: 'ada', runner: 'claude' }];   // what kr.agentsOf gives the sweep

test('#10454: the sweep notes a fresh refusal once read, and a later call that went through recovers it', async () => {
  const { file, notes, deps } = setup();
  const now = Date.parse('2026-12-08T05:10:00.000Z');
  await kr.sweep({ agents: ROSTER, now, deps });   // the first sweep starts at the end: an empty file
  fs.appendFileSync(file, use('a', 'kosmos post x hi', '2026-12-08T05:09:00.000Z') + '\n' + result('a', DENIED('kosmos post x hi'), true, '2026-12-08T05:09:00.000Z') + '\n');
  await kr.sweep({ agents: ROSTER, now, deps });
  assert.deepEqual(notes, [['note', 'ada-s', 'kosrefused', kr.EVIDENCE]]);
  // Another subcommand going through does not end it (review 1: a rule on `kosmos post` alone).
  fs.appendFileSync(file, use('b', 'kosmos task list x', '2026-12-08T05:11:00.000Z') + '\n' + result('b', 'ok', false, '2026-12-08T05:11:00.000Z') + '\n');
  await kr.sweep({ agents: ROSTER, now: now + 60000, deps });
  assert.equal(notes.length, 1, 'kosmos task went through, but post is still refused');
  // An OLDER success of the same subcommand, read late, does not end it (review 1).
  fs.appendFileSync(file, use('c', 'kosmos post x hi', '2026-12-08T05:00:00.000Z') + '\n' + result('c', 'ok', false, '2026-12-08T05:00:00.000Z') + '\n');
  await kr.sweep({ agents: ROSTER, now: now + 120000, deps });
  assert.equal(notes.length, 1, 'an older post success does not clear a newer post refusal');
  // A newer success of the same subcommand does.
  fs.appendFileSync(file, use('d', 'kosmos post x hi', '2026-12-08T05:12:00.000Z') + '\n' + result('d', 'ok', false, '2026-12-08T05:12:00.000Z') + '\n');
  await kr.sweep({ agents: ROSTER, now: now + 180000, deps });
  assert.deepEqual(notes[1], ['recovered', 'ada-s', 'kosrefused']);
});

test('#10454: a cold transcript is not looked at again for COLD_RECHECK_MS (review 1: no stat walk every minute)', async () => {
  const { notes, deps } = setup();
  let stats = 0;
  deps.stat = async () => { stats++; return { size: 0, mtimeMs: 0 }; };
  const now = Date.parse('2026-12-08T05:10:00.000Z');
  await kr.sweep({ agents: ROSTER, now, deps });
  await kr.sweep({ agents: ROSTER, now: now + 60000, deps });
  assert.equal(stats, 1, 'stat once, then skipped while cold');
  await kr.sweep({ agents: ROSTER, now: now + kr.COLD_RECHECK_MS + 1, deps });
  assert.equal(stats, 2, 'looked at again after the recheck time');
  assert.deepEqual(notes, []);
});

test('#10454 review 7: a board restart raises a standing refusal again from the tail; an older one is not; a stale one, another runner, Windows and a bad roster are skipped', async () => {
  const { file, notes, deps } = setup();
  const now = Date.parse('2026-12-08T05:10:00.000Z');
  // A refusal 40 minutes before the restart still stands: the first sweep raises it again (the push file holds the push).
  const t = new Date(now - 40 * 60000).toISOString();
  fs.writeFileSync(file, use('a', 'kosmos post x hi', t) + '\n' + result('a', DENIED('kosmos post x hi'), true, t) + '\n');
  await kr.sweep({ agents: ROSTER, now, deps });
  assert.equal(notes.length, 1, 'a refusal under FORGET_MS old is raised again after a restart');
  // Control: one older than FORGET_MS is not.
  const gone = setup();
  const tg = new Date(now - kr.FORGET_MS - 60000).toISOString();
  fs.writeFileSync(gone.file, use('a', 'kosmos post x hi', tg) + '\n' + result('a', DENIED('kosmos post x hi'), true, tg) + '\n');
  await kr.sweep({ agents: ROSTER, now, deps: gone.deps });
  assert.deepEqual(gone.notes, []);
  // And one that went through after it, in the same tail, is not raised.
  const fixed = setup();
  const t2 = new Date(now - 30 * 60000).toISOString();
  fs.writeFileSync(fixed.file, use('a', 'kosmos post x hi', t) + '\n' + result('a', DENIED('kosmos post x hi'), true, t) + '\n' + use('b', 'kosmos post x hi', t2) + '\n' + result('b', 'ok', false, t2) + '\n');
  await kr.sweep({ agents: ROSTER, now, deps: fixed.deps });
  assert.deepEqual(fixed.notes, [], 'a rule since changed is not raised after a restart');
  // Older than FRESH_MS: not raised.
  const old = setup();
  await kr.sweep({ agents: ROSTER, now, deps: old.deps });
  const t0 = new Date(now - kr.FRESH_MS - 1000).toISOString();
  fs.appendFileSync(old.file, use('a', 'kosmos post x hi', t0) + '\n' + result('a', DENIED('kosmos post x hi'), true, t0) + '\n');
  await kr.sweep({ agents: ROSTER, now, deps: old.deps });
  assert.deepEqual(old.notes, []);
  for (const [agents, extra] of [
    [[{ ...ROSTER[0], runner: 'codex' }], {}],
    [ROSTER, { platform: 'win32' }],
    [null, {}],
  ]) {
    const s = setup();
    await kr.sweep({ agents, now, deps: { ...s.deps, ...extra } });
    fs.appendFileSync(s.file, use('a', 'kosmos post x hi', t) + '\n' + result('a', DENIED('kosmos post x hi'), true, t) + '\n');
    await kr.sweep({ agents, now, deps: { ...s.deps, ...extra } });
    assert.deepEqual(s.notes, [], JSON.stringify(extra) + ' ' + JSON.stringify(agents && agents[0].runner));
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
  assert.match(card[1], /^A permission rule refused one of its kosmos commands/);
  assert.match(card[1], /If the rule is yours/);   // review 2: a company's rule reads the same
  assert.match(card[1], /never changes them/);
  assert.doesNotMatch(card[1], /stopped|gave up/);
  assert.match(html, /kos_refused: \['A permission rule refused one of its kosmos commands\. If the rule is yours/);
  assert.match(html, /items\.some\(\(it\) => it && it\.cls === 'kosrefused'\)\) return \[PJ_NEEDS_WHY\.kos_refused\[0\]/);
  assert.match(html, /a\.ownBound\.items\.find\(\(x\) => x && x\.cls === 'kosrefused'\) \|\| a\.ownBound\.items\[0\]/);   // review 4: the card too
});

test("#10454: the agent's own project and its tasks word it as a refusal, not a give-up (review 1 blocker)", () => {
  const projects = require('./projects');
  const raised = (cls) => ({ present: true, tied: true, state: 'working', ownBound: { raised: true, items: [{ cls, sinceAt: 1, evidence: 'x', forMs: 120000 }] } });
  assert.equal(projects.needsYouReason(raised('kosrefused'), 'p'), 'kos_refused');
  assert.equal(projects.needsYouReason(raised('quota'), 'p'), 'own_bound', 'control: a give-up keeps its reason');
  assert.ok(require('./cardlabel').NEEDS_REASONS.includes('kos_refused'));
});

test('#10454 review 2: a chained kosmos call that went through clears; it never raises', async () => {
  const { file, notes, deps } = setup();
  const now = Date.parse('2026-12-08T05:10:00.000Z');
  await kr.sweep({ agents: ROSTER, now, deps });
  fs.appendFileSync(file, use('a', 'cd d && kosmos post r x', '2026-12-08T05:08:00.000Z') + '\n' + result('a', DENIED('cd d && kosmos post r x'), true, '2026-12-08T05:08:00.000Z') + '\n');
  await kr.sweep({ agents: ROSTER, now, deps });
  assert.deepEqual(notes, [], 'a refused chained call raises nothing');
  fs.appendFileSync(file, use('b', 'kosmos post r x', '2026-12-08T05:09:00.000Z') + '\n' + result('b', DENIED('kosmos post r x'), true, '2026-12-08T05:09:00.000Z') + '\n');
  await kr.sweep({ agents: ROSTER, now, deps });
  assert.equal(notes.length, 1);
  // Equal time is not after: the same instant cannot show the rule was changed.
  fs.appendFileSync(file, use('c', 'cd d && kosmos post r y', '2026-12-08T05:09:00.000Z') + '\n' + result('c', 'ok', false, '2026-12-08T05:09:00.000Z') + '\n');
  await kr.sweep({ agents: ROSTER, now: now + 1000, deps });
  assert.equal(notes.length, 1, 'a success at the same instant does not clear');
  fs.appendFileSync(file, use('d', 'cd d && kosmos post r y', '2026-12-08T05:10:30.000Z') + '\n' + result('d', 'ok', false, '2026-12-08T05:10:30.000Z') + '\n');
  await kr.sweep({ agents: ROSTER, now: now + 60000, deps });
  assert.deepEqual(notes[1], ['recovered', 'ada-s', 'kosrefused'], 'a later chained success clears');
  assert.deepEqual([...kr.kosmosSubsAnywhere('git -C ~/work/kosmos log')], [], 'a path is not a kosmos call');
});

test('#10454 review 2: a refused subcommand not refused again for FORGET_MS is forgotten', async () => {
  const { file, notes, deps } = setup();
  const now = Date.parse('2026-12-08T05:10:00.000Z');
  await kr.sweep({ agents: ROSTER, now, deps });
  fs.appendFileSync(file, use('a', 'kosmos post x hi', '2026-12-08T05:09:00.000Z') + '\n' + result('a', DENIED('kosmos post x hi'), true, '2026-12-08T05:09:00.000Z') + '\n');
  await kr.sweep({ agents: ROSTER, now, deps });
  assert.equal(deps.book.agents.get('ada-s').size, 1);
  await kr.sweep({ agents: ROSTER, now: Date.parse('2026-12-08T05:09:00.000Z') + kr.FORGET_MS - 1, deps });
  assert.equal(deps.book.agents.has('ada-s'), true, 'kept just before');
  await kr.sweep({ agents: ROSTER, now: Date.parse('2026-12-08T05:09:00.000Z') + kr.FORGET_MS, deps });
  assert.equal(deps.book.agents.has('ada-s'), false, 'forgotten at FORGET_MS');
  assert.deepEqual(notes[1], ['recovered', 'ada-s', 'kosrefused'], 'and the card line ends with it');
});

test('#10454 review 3: the once-a-day push is kept on disk and only for a push that went', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kosref-')), kr.PUSH_FILE);
  const t = Date.parse('2026-12-08T05:00:00.000Z');
  let book = {};
  assert.equal(kr.pushDue('ada-s', t, file, book), true);
  kr.pushTold('ada-s', t, file, book);
  assert.equal(kr.pushDue('ada-s', t + 60000, file, book), false, 'a flip a minute later is not pushed');
  assert.equal(kr.pushDue('bob-s', t + 60000, file, book), true, 'another agent is');
  book = {};   // a board restart: memory empty, the file remains
  assert.equal(kr.pushDue('ada-s', t + 3600000, file, book), false, 'a restart does not re-arm the day');
  assert.equal(kr.pushDue('ada-s', t + kr.PUSH_EVERY_MS, file, book), true, 'a day later it is due');
  kr.pushUntold('ada-s', t, file, book);
  assert.equal(kr.pushDue('ada-s', t + 60000, file, {}), true, 'a push that did not go out is not counted');
  fs.writeFileSync(file, '{not json');
  assert.equal(kr.pushDue('ada-s', t, file, {}), true, 'an unreadable file reads as not told');
});

test('#10454 review 2: the transcript list is read again only every LIST_EVERY_MS', async () => {
  const { deps } = setup();
  let lists = 0;
  const inner = deps.transcriptsIn;
  deps.transcriptsIn = async (d) => { lists++; return inner(d); };
  const now = Date.parse('2026-12-08T05:10:00.000Z');
  await kr.sweep({ agents: ROSTER, now, deps });
  await kr.sweep({ agents: ROSTER, now: now + 60000, deps });
  assert.equal(lists, 1);
  await kr.sweep({ agents: ROSTER, now: now + kr.LIST_EVERY_MS, deps });
  assert.equal(lists, 2);
});

test('#10454: server.js runs the sweep in the 60 s tick before the own-bounds tell, and limits the push', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const sweepAt = src.indexOf('krm.sweep({ agents: krm.agentsOf(roster)');
  const tellAt = src.indexOf('ownbounds.sweepRoster({');
  assert.ok(sweepAt > 0 && tellAt > sweepAt, 'the sweep runs before sweepRoster');
  assert.ok(src.slice(sweepAt, tellAt).includes("ownbounds.note(k, c, e)"), 'it notes through ownbounds');
  // The push limit's behaviour is tested through tellOwnBound itself in server.kosrefused-10454.test.js.
});

test('#10454: a refused kosmos call with no subcommand counts (measured: Claude Code 2.1.339 refused `kosmos --version`)', () => {
  // The rows as Claude Code 2.1.339 wrote them in a headless run with deny Bash(kosmos *), 2026-12-08.
  const t = '2026-12-08T06:20:00.000Z';
  const s = kr.scanText(use('toolu_01', 'kosmos --version', t) + '\n' + result('toolu_01', 'Permission to use Bash with command kosmos --version has been denied.', true, t), new Map());
  assert.deepEqual(s.refused.map((r) => [r.toolUseId, r.sub]), [['toolu_01', '']]);
});

test('#10454 review 4: a kosmos call piped into read-only filters is still one kosmos call; anything else is not', () => {
  assert.equal(kr.kosmosCallOf('kosmos task list fleetbuilders | head -20'), 'task list');
  assert.equal(kr.kosmosCallOf('/Users/u/.local/share/kosmos/bin/kosmos task list p --mine | tail -5 | wc -l'), 'task list');
  // Review 6: a filter a rule may deny (cat, jq, grep) is not read, so its refusal is never pinned on kosmos.
  for (const c of ['kosmos task list p | cat', "kosmos task list p --json | jq '.[]'", 'kosmos task list p | grep open']) assert.equal(kr.kosmosCallOf(c), null, c);
  for (const c of ['kosmos task list p | sh', 'kosmos task list p | head; rm -f x', 'kosmos task list p | tee out.txt', 'kosmos post r hi || echo no',
    'kosmos task list p | head > out.txt', 'kosmos task list p | $(echo head)', 'echo hi | kosmos post --stdin r']) assert.equal(kr.kosmosCallOf(c), null, c);
});

test('#10454 review 5: a heredoc body that quotes a kosmos command is text, not a call that went through', () => {
  const card = "gh issue comment 1 --body-file - <<'E'\nkosmos post fleetbuilders hi\nE";
  assert.deepEqual([...kr.kosmosSubsAnywhere(card)], []);
  assert.deepEqual([...kr.kosmosSubsAnywhere("cd d && kosmos post r x <<'E'\nkosmos task list p\nE")], ['post'], 'the real call outside the body still counts');
});

test('#10454 review 5: an agent that leaves the roster leaves the sweep book', async () => {
  const { file, deps } = setup();
  const now = Date.parse('2026-12-08T05:10:00.000Z');
  await kr.sweep({ agents: ROSTER, now, deps });
  fs.appendFileSync(file, use('a', 'kosmos post x hi', '2026-12-08T05:09:00.000Z') + '\n' + result('a', DENIED('kosmos post x hi'), true, '2026-12-08T05:09:00.000Z') + '\n');
  await kr.sweep({ agents: ROSTER, now, deps });
  assert.equal(deps.book.agents.has('ada-s'), true);
  await kr.sweep({ agents: [], now: now + 60000, deps });
  assert.equal(deps.book.agents.has('ada-s'), false);
  assert.equal(deps.book.lists.has('ada-s'), false);
});

test('#10454 review 6: a <<< here-string is not a heredoc', () => {
  assert.deepEqual([...kr.kosmosSubsAnywhere('cd d && kosmos reply <<<"hi"\nkosmos post r x')], ['reply', 'post']);
});

test('#10454 review 7: text that only mentions a kosmos command is not a call, and a long command is read in linear time', () => {
  for (const c of ['grep -nE "refused|kosmos post" board.log', 'git commit -m "fix x\nkosmos post now reads stdin"', 'rg "(kosmos task" engine/']) assert.deepEqual([...kr.kosmosSubsAnywhere(c)], [], c);
  const big = "node -e '" + 'a(b);c|d&e'.repeat(10000) + "'";
  const t = process.hrtime.bigint();
  kr.kosmosSubsAnywhere(big); kr.kosmosSubsAnywhere('a(b);c|d&e'.repeat(10000));
  assert.ok(Number(process.hrtime.bigint() - t) / 1e6 < 200, 'two 100k-character commands took under 200 ms');
});

test('#10454 review 8: a command group is keyed by its verb, so a rule on one verb is not cleared by another', async () => {
  assert.equal(kr.kosmosCallOf('kosmos task add fleetbuilders "x"'), 'task add');
  assert.equal(kr.kosmosCallOf('kosmos task list p | head'), 'task list');
  assert.equal(kr.kosmosCallOf('kosmos post --stdin r <<\'E\'\nhi\nE'), 'post');
  const { file, notes, deps } = setup();
  const now = Date.parse('2026-12-08T05:10:00.000Z');
  await kr.sweep({ agents: ROSTER, now, deps });
  const t1 = '2026-12-08T05:08:00.000Z', t2 = '2026-12-08T05:09:00.000Z';
  fs.appendFileSync(file, use('a', 'kosmos task add p x', t1) + '\n' + result('a', DENIED('kosmos task add p x'), true, t1) + '\n'
    + use('b', 'kosmos task list p', t2) + '\n' + result('b', 'ok', false, t2) + '\n');
  await kr.sweep({ agents: ROSTER, now, deps });
  await kr.sweep({ agents: ROSTER, now: now + 60000, deps });
  assert.ok(!notes.some((n) => n[0] === 'recovered'), 'task list going through does not clear a refused task add');
  assert.ok(deps.book.agents.get('ada-s').has('task add'));
});

test('#10454: a heredoc line with many redirections and a failing tail is read in linear time (no backtracking)', () => {
  const c = 'kosmos post <<E' + ' >>x'.repeat(2000) + ' (\nx\nE';
  const t = Date.now();
  assert.equal(kr.kosmosCallOf(c), null);
  assert.ok(Date.now() - t < 200, 'took ' + (Date.now() - t) + ' ms');
  assert.equal(kr.kosmosCallOf("kosmos post --stdin r <<'E' >/dev/null 2>&1\nhi\nE"), 'post', 'the measured shape still reads');
  assert.equal(kr.kosmosCallOf('kosmos post --stdin r <<E &>/dev/null\nx\nE'), 'post');
  assert.equal(kr.kosmosCallOf('kosmos post --stdin r <<E >>log.txt\nx\nE'), null, '#10464 review 5: a redirection to a file is not read');
});
