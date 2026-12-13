'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10956 (follow-ups from the #10949 review):
 * - the "other free members" count leaves out a member already at the per-agent hourly cap, as the Assigner could not
 *   have given it the task this pass;
 * - a name that is not a string (only hand-edited data) is no name on the page and in the CLIs, as the iPhone reads it;
 * - every Assigner `made` the code builds carries `why` or is a take-back, so no Assigner give records a bare row.
 *
 *   node --test engine/assignerwhy-10956.test.js
 */

const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

// Sandbox every root BEFORE requiring status/fleet/projects (they resolve roots at require time).
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'assigner-why2-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');

const test = require('node:test');
const assert = require('node:assert/strict');

const fleet = require('../test-support/fleet');
const status = require('./status');
const projects = require('./projects');
const tasks = require('./tasks');
const commitments = require('./commitments');
const a = require('./assigner');
const { phrase } = require('./taskactphrase');
const page = require('../test-support/page');
const { execFileSync } = require('node:child_process');

test.after(() => { try { fleet.restore(); } catch { /* best effort */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const T0 = 1_000_000_000_000;
let seq = 0;
function world(names) {
  const board = fleet.install(names.map((n) => fleet.agent(n, { state: 'idle' })));
  const key = {};
  for (const n of names) {
    const card = board.agents.find((c) => c.sessionName === n) || board.agents.find((c) => (c.sessionName || '').startsWith(n));
    key[n] = card ? card.sessionName : n;
    const r = commitments.report(key[n], []);
    assert.ok(r && r.ok !== false, 'fixture: commitments report refused: ' + JSON.stringify(r));
  }
  const cards = status.snapshot().agents;
  const states = () => new Map(cards.filter(a.idleCard).map((c) => [c.sessionName, commitments.read(c.sessionName).state]));
  return { cards, key, states, restore: board.restore };
}
/* Two steps IDLE_MS apart, as the Assigner runs; `given` names sessions the hour's log already shows given work. */
function afterIdle(w, given = []) {
  const base = { roster: w.cards, setting: { on: true }, records: projects.readAll(), commitments: w.states() };
  const first = a.step({ prev: undefined, ...base, now: T0 });
  const prev = { ...first.next, log: [...(first.next.log || []), ...given.map((session) => ({ at: T0, session }))] };
  return a.step({ prev, ...base, now: T0 + a.IDLE_MS });
}

test('kosmos#10956 a member at the per-agent hourly cap is not counted as one who could have been given the task', () => {
  const w = world(['c1', 'c2']);
  try {
    const p = projects.create({ name: 'Why Cap ' + (++seq) });
    for (const k of ['c1', 'c2']) projects.addAgent(p.id, w.key[k], w.cards);
    tasks.create(p.id, { sentence: 'the only task', made: { via: 'screen' } });
    const open = afterIdle(w);
    assert.equal(open.toAssign.length, 1, 'fixture: one give: ' + JSON.stringify(open.toAssign));
    assert.equal(open.toAssign[0].why.others, 1, 'CONTROL: with nobody capped, the other member counts');
    const pickedFirst = open.toAssign[0].session;
    const other = pickedFirst === w.key.c1 ? w.key.c2 : w.key.c1;
    // Review 4: as many of its gives in the hour as the cap allows, so a higher cap still caps it here.
    const capped = afterIdle(w, Array(a.MAX_PER_AGENT_PER_HOUR).fill(other));
    assert.equal(capped.toAssign.length, 1, 'fixture: still one give: ' + JSON.stringify(capped.toAssign));
    assert.equal(capped.toAssign[0].session, pickedFirst, 'fixture: the capped member was not the one given it');
    assert.equal(capped.toAssign[0].why.others, 0, 'a member the hourly cap holds back was counted');
  } finally { w.restore(); }
});

test('kosmos#10956 a name that is not a string is no name, in the CLI words and on the page', () => {
  const names = { 'leo-discord': 'Leo' };
  const say = (ev) => phrase(ev, (sn) => names[sn] || null);
  assert.equal(say({ kind: 'assigned', who: 'leo-discord', via: 'assigner', from: 'leo-discord', freeMin: 20 }).startsWith('The Assigner moved a part to Leo'), true, 'CONTROL: a string from is a move');
  assert.equal(say({ kind: 'assigned', who: 'leo-discord', via: 'assigner', from: { x: 1 }, freeMin: 20 }), 'The Assigner put Leo on a part: Leo had been free for at least 20 minutes', 'an object from read as a move');
  assert.equal(say({ kind: 'assigned', who: 42, via: 'assigner', freeMin: 20 }), 'A part left with nobody on it', 'a number who read as a name');
  assert.equal(say({ kind: 'assigned', who: ['leo-discord'] }), 'A part left with nobody on it', 'an array who read as a name');
});

/* Review 1: every object holding via 'assigner' (any quotes, any key order), read to its balanced closing brace.
   Review 2: comments are blanked first (same length, so positions hold). Braces inside a string are still counted:
   today's objects have none, and a reader thrown off that way ends the object early, so it fails loudly and prints
   the object rather than passing. */
const withoutComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' ')).replace(/(^|[^:'"`\\])\/\/[^\n]*/g, (c, pre) => pre + ' '.repeat(c.length - pre.length));
function assignerObjects(raw) {
  const src = withoutComments(raw);
  const out = [];
  const re = /via\s*:\s*['"`]assigner['"`]/g;
  let m;
  while ((m = re.exec(src))) {
    let i = m.index; let depth = 0;
    for (; i >= 0; i -= 1) { if (src[i] === '}') depth += 1; else if (src[i] === '{') { if (depth === 0) break; depth -= 1; } }
    let j = m.index; depth = 0;
    for (; j < src.length; j += 1) { if (src[j] === '{') depth += 1; else if (src[j] === '}') { if (depth === 0) break; depth -= 1; } }
    out.push(i >= 0 && j < src.length ? src.slice(i, j + 1) : src.slice(m.index, m.index + 200));
  }
  return out;
}
// Review 3: a key, so preceded by { or , (a word inside a string value is not one).
const carriesWhy = (o) => /[{,]\s*why\s*[,}:]/.test(o) || /[{,]\s*takeBack\s*:\s*true\b/.test(o);

test('kosmos#10956 every Assigner made the code builds carries why, or is a take-back', () => {
  const root = path.join(__dirname, '..');
  // Review 2: every tracked non-test .js file, not only server.js and engine/.
  let listed;
  try { listed = execFileSync('git', ['-C', root, 'ls-files', '-z', '--', '*.js'], { encoding: 'utf8' }); } catch (err) { assert.fail('this guard needs a git checkout (git ls-files failed: ' + err.message.split('\n')[0] + ')'); }
  const tracked = listed.split('\0')
    .filter((f) => f && !f.endsWith('.test.js') && !f.startsWith('node_modules/') && !f.includes('/node_modules/'));
  assert.ok(tracked.includes('server.js') && tracked.includes('engine/assigner.js'), 'fixture: git ls-files listed the source');
  const holders = tracked.filter((f) => /via\s*:\s*['"`]assigner['"`]/.test(fs.readFileSync(path.join(root, f), 'utf8'))).sort();
  assert.deepEqual(holders, ['engine/tasks.js', 'server.js'], 'the files that build an Assigner give changed; check each new one carries why (or takeBack), then update this list: ' + holders.join(', '));
  const files = holders.filter((f) => f !== 'engine/tasks.js');   // tasks.js's are what assignerWhy RETURNS, not a made a caller passes
  let found = 0;
  for (const f of files) {
    const raw = fs.readFileSync(path.join(root, f), 'utf8');
    const objs = assignerObjects(raw);
    /* Review 3: as many objects read as the raw file has matches, so a span the comment blanking swallowed (a '/*' inside
       a string) or a new give fails here instead of passing unread. A mention in a real comment would also fail it: then
       reword the comment or count it here. */
    assert.equal(objs.length, (raw.match(/via\s*:\s*['"`]assigner['"`]/g) || []).length, f + ': the reader did not see every Assigner give');
    for (const o of objs) {
      found += 1;
      assert.ok(carriesWhy(o), f + ': an Assigner give that records no why: ' + o.slice(0, 200));
    }
  }
  assert.equal(found, 3, 'the three made objects server.js builds today; a new, removed or hidden Assigner give: check each carries why (or takeBack), then update this count. Found ' + found);
  // CONTROLS: the reader finds other spellings and orders, through nested braces, and the check can fail.
  const odd = assignerObjects('x({ onlyIfFree: true, ...(a ? { b } : {}), via:"assigner" }); y({ via: `assigner`, why })');
  assert.equal(odd.length, 2, 'the reader missed a spelling: ' + JSON.stringify(odd));
  assert.equal(carriesWhy(odd[0]), false, 'CONTROL: a give with no why passed');
  assert.equal(carriesWhy(odd[1]), true, 'CONTROL: a shorthand why was missed');
  assert.equal(carriesWhy(assignerObjects("z({ via: 'assigner', // why,\n onlyIfFree: true })")[0]), false, 'CONTROL: a why in a comment passed');
  assert.equal(carriesWhy("{ via: 'assigner', note: 'why, not' }"), false, 'CONTROL: a why inside a string value passed');
  // Known gap, stated: a trailing comment straight after a quote ('a'// why,) is not blanked.
});

test('kosmos#10956 review 1: a message notice with a non-string from does not say "from null"', () => {
  const ev = { kind: 'kept-sent', from: { x: 1 }, to: 'leo-discord' };
  const words = phrase(ev, (sn) => (sn === 'leo-discord' ? 'Leo' : null));
  assert.ok(typeof words === 'string' && words.length > 0, 'fixture: kept-sent has words: ' + words);
  assert.doesNotMatch(words, /null|\[object/, 'a non-string from leaked: ' + words);
  const ok = phrase({ ...ev, from: 'leo-discord' }, (sn) => (sn === 'leo-discord' ? 'Leo' : null));
  assert.match(ok, /from Leo/i, 'CONTROL: a string from is named: ' + ok);
  // Review 2: the page's copy, run, says the same (the CLI and the page are word for word, #5874).
  const SCRIPT = page.scriptOf(fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8'));
  const pagePhrase = (e) => new Function('tkMemberName', page.lift(SCRIPT, 'tkActPhrase') + '\nreturn tkActPhrase;')((p, sn) => (sn === 'leo-discord' ? 'Leo' : sn))(e, {});
  assert.doesNotMatch(pagePhrase(ev), /null|\[object/, 'the page leaked a non-string from: ' + pagePhrase(ev));
  assert.match(pagePhrase({ ...ev, from: 'leo-discord' }), /from Leo/i, 'CONTROL: the page names a string from');
  assert.equal(pagePhrase({ kind: 'assigned', who: 42, via: 'assigner', freeMin: 20 }), 'A part left with nobody on it', 'the page read a number as a name');
});
