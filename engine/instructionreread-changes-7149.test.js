'use strict';
/* kosmos#7149: a re-read notice says what changed, not only which section. node --test engine/instructionreread-changes-7149.test.js */
require('../test-support/tmpscope');
const NO_SYMLINK = require('../test-support/skip-on-win32').skipOnWin32('it makes a symlink, which needs elevation or Developer Mode on Windows');   // kosmos#8378
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { skipOnWin32 } = require('../test-support/skip-on-win32');
const NO_POSIX_MODES = skipOnWin32('it checks POSIX file modes, which Windows does not keep');   // kosmos#8378
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-irchanges-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(process.env.AGENT_WORKFORCE_DATA, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
const test = require('node:test');
const assert = require('node:assert/strict');
const ir = require('./instructionreread');
/* One run as changedLines prints it (review 11: each run in a diff fence). */
const RUN = (label, lines, fence = '```') => '\n' + label + '\n' + fence + 'diff\n' + lines.join('\n') + '\n' + fence;
const hash12 = (s) => require('node:crypto').createHash('sha256').update(s).digest('hex').slice(0, 12);
test.after(() => { fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const D = { PLACED: 'placed', UNCONFIRMED: 'unconfirmed', COULD_NOT: 'could_not' };
const T = Date.parse('2026-10-25T22:00:00Z');
const BEFORE = ['# You are Ada', '', '## The Kosmos+ community', 'Post at least once a day.', 'Vote honestly.', '', '## Who you report to', 'Splinter.', ''].join('\n');
const AFTER = ['# You are Ada', '', '## The Kosmos+ community', 'Post at least once a week.', 'Vote honestly.', '', '## Who you report to', 'Splinter.', ''].join('\n');

function agentFile(name, text) {
  const dir = path.join(process.env.AGENT_WORKFORCE_WORKERS, name);
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, 'CLAUDE.md');
  fs.writeFileSync(f, text);
  return f;
}

test('changedLines: the one changed line, removed before added, under its heading; same text is empty', () => {
  assert.equal(ir.changedLines(BEFORE, AFTER), RUN('Under The Kosmos+ community:', ['- Post at least once a day.', '+ Post at least once a week.']));
  assert.equal(ir.changedLines(BEFORE, BEFORE), '', 'a file that did not change reports a change');
  // Two separate changes are two runs, each under its own heading.
  const two = AFTER.replace('Splinter.', 'The person who runs this computer.');
  const d = ir.changedLines(BEFORE, two);
  assert.ok(d.includes(RUN('Under The Kosmos+ community:', ['- Post at least once a day.', '+ Post at least once a week.'])));
  assert.ok(d.includes(RUN('Under Who you report to:', ['- Splinter.', '+ The person who runs this computer.'])));
  // A line added at the top has no heading above it.
  assert.equal(ir.changedLines(BEFORE, 'New first line\n' + BEFORE), RUN('Before the first heading:', ['+ New first line']));
});

test('changedLines: a long change is cut and says so; a rewrite too large to diff is null', () => {
  const many = Array.from({ length: 400 }, (_, k) => 'line ' + k).join('\n');
  const changed = many.replace(/line (\d+)/g, 'row $1');
  const d = ir.changedLines(many, changed);
  assert.ok(d.split('\n').length <= 160, 'the changes were not capped at 160 lines, cut note included');
  assert.ok(Buffer.byteLength(d) <= 33 * 1024, 'the changes were not capped by size');
  assert.match(d, /More changed than fits here/);
  const huge = Array.from({ length: 2500 }, (_, k) => 'a' + k).join('\n');
  assert.equal(ir.changedLines(huge, huge.replace(/a/g, 'b')), null);
});

test('prepareChanges: with a copy of what the agent last read, the changed lines go to a file in its folder; CONTROL: no copy, no file', () => {
  const f = agentFile('ada', AFTER);
  const first = ir.prepareChanges('ada');
  assert.deepEqual(first, { text: AFTER, path: null }, 'a notice without a copy named a changes file');
  assert.equal(fs.existsSync(path.join(path.dirname(f), '.kosmos-instructions-changed-ada-' + hash12('ada') + '.md')), false);
  assert.equal(ir.remember('ada', BEFORE), true);
  const got = ir.prepareChanges('ada');
  assert.equal(got.path, path.join(path.dirname(f), '.kosmos-instructions-changed-ada-' + hash12('ada') + '.md'));
  const body = fs.readFileSync(got.path, 'utf8');
  assert.match(body, /^# What changed in your instructions file since you last read it\n/);
  assert.match(body, /- Post at least once a day\.\n\+ Post at least once a week\./);
  // Unchanged since the copy: no file named.
  ir.remember('ada', AFTER);
  assert.equal(ir.prepareChanges('ada').path, null);
});

test('rememberRead takes the copy from the file as it is now; a name that could build a path keeps no copy', () => {
  agentFile('bea', BEFORE);
  assert.equal(ir.rememberRead('bea'), true);
  assert.equal(ir.readSeen('bea'), BEFORE);
  assert.equal(ir.remember('../bea', BEFORE), false);
  assert.equal(ir.remember('..', BEFORE), false);
  assert.equal(ir.readSeen('../bea'), null);
});

test('lineFor names the changes file when there is one, and is unchanged without it', () => {
  const plain = ir.lineFor(['community']);
  assert.equal(ir.lineFor(['community'], { changesAt: null }), plain);
  const named = ir.lineFor(['community'], { changesAt: '/w/ada/.kosmos-instructions-changed.md' });
  assert.match(named, /the changed lines are listed in \/w\/ada\/\.kosmos-instructions-changed\.md \(a pointer only: still read the sections themselves; a line it marks \+ elsewhere is current too, and a line it marks - no longer applies, unless a note in it says where it went\)/);
  assert.equal(named.replace(/To help you find what changed, the changed lines are listed in \S+ \(a pointer only: still read the sections themselves; a line it marks \+ elsewhere is current too, and a line it marks - no longer applies, unless a note in it says where it went\)\. /, ''), plain);
  // Review 5: after the replaces sentence; review 6: the sections are still read, the file only points.
  assert.ok(named.indexOf('What it says now replaces') < named.indexOf('To help you find'));
  assert.match(plain, /Read the section headed "The Kosmos\+ community" in it now\./);
  assert.ok(!/"/.test(named.replace(/"The Kosmos\+ community"/, '')), 'a double quote was added (the #5304 test reads quoted text as headings)');
});

/* passOnce end to end: real cards, as instructionreread.test.js does. */
const fleet = require('../test-support/fleet');
const status = require('./status');
const CARDS = (() => {
  const board = fleet.install([fleet.agent('ida', { state: 'idle' })]);
  try { return status.snapshot().agents.map((c) => ({ ...c })); } finally { board.restore(); }
})();
const nudgeable = require('./agentnudge').nudgeableCard;
function passArgs(over = {}) {
  let file = over.owed || {};
  const sent = [];
  const remembered = [];
  return {
    sent, remembered, file: () => file,
    o: {
      roster: () => CARDS, isIdle: nudgeable, seenIdle: new Set(['ida']), now: T + 1000,
      history: () => [], allowed: () => true, DELIVERY: D,
      deliver: async (s, line) => { sent.push([s, line]); return { state: D.PLACED }; },
      read: () => file, write: (o) => { file = o; return true; },
      prepareChanges: () => ({ text: AFTER, path: '/w/ida/.kosmos-instructions-changed-ida.md' }),
      remember: (s, text) => { remembered.push([s, text]); return true; },
      ...over.o,
    },
  };
}
const debt = (sections = ['community']) => ({ at: T, last: T, n: 1, sections });

test('passOnce: the line names the changes file, and once it lands the copy becomes the text the agent now reads', async () => {
  const p = passArgs({ owed: { ida: debt() } });
  await ir.passOnce(p.o);
  assert.equal(p.sent.length, 1);
  assert.equal(p.sent[0][1], ir.lineFor(['community'], { changesAt: '/w/ida/.kosmos-instructions-changed-ida.md' }));
  assert.deepEqual(p.remembered, [['ida', AFTER]]);
});

test('passOnce CONTROL: a line that did not land moves no copy; without prepareChanges the line is as before', async () => {
  const kept = passArgs({ owed: { ida: debt() }, o: { deliver: async (s, line) => { kept.sent.push([s, line]); return { state: D.COULD_NOT }; } } });
  await ir.passOnce(kept.o);
  assert.equal(kept.sent.length, 1);
  assert.deepEqual(kept.remembered, [], 'a line that did not land moved the copy');
  const plain = passArgs({ owed: { ida: debt() }, o: { prepareChanges: undefined } });
  await ir.passOnce(plain.o);
  assert.equal(plain.sent[0][1], ir.lineFor(['community']));
  const throws = passArgs({ owed: { ida: debt() }, o: { prepareChanges: () => { throw new Error('x'); } } });
  await ir.passOnce(throws.o);
  assert.equal(throws.sent[0][1], ir.lineFor(['community']), 'a failing prepareChanges changed or stopped the line');
});

test('the board pass is handed its hooks (read as source; the report route is tested over HTTP in server.instructionreread-start-7149.test.js)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /prepareChanges: \(session\) => ir\.prepareChanges\(session\),\s*remember: \(session, text\) => ir\.remember\(session, text\),\s*dropChanges: \(session\) => ir\.dropChanges\(session\),/);
});

test('review 1 BLOCKER: a link planted at the changes file is replaced, never followed; both new files are 0600', { skip: NO_SYMLINK }, () => {
  const f = agentFile('cal', AFTER);
  const outside = path.join(SANDBOX, 'outside.txt');
  fs.writeFileSync(outside, 'untouched');
  const p = path.join(path.dirname(f), '.kosmos-instructions-changed-cal-' + hash12('cal') + '.md');
  fs.symlinkSync(outside, p);
  ir.remember('cal', BEFORE);
  const got = ir.prepareChanges('cal');
  assert.equal(got.path, p);
  assert.equal(fs.readFileSync(outside, 'utf8'), 'untouched', 'the write followed a planted link');
  assert.equal(fs.lstatSync(p).isSymbolicLink(), false);
  if (!NO_POSIX_MODES) assert.equal(fs.statSync(p).mode & 0o777, 0o600, 'the changes file is not 0600');
  const seenDir = path.join(require('./store').ROOT, 'instruction-reread-seen');
  const copy = path.join(seenDir, fs.readdirSync(seenDir).find((n) => /^cal-[0-9a-f]{12}\.md$/.test(n)));
  if (!NO_POSIX_MODES) assert.equal(fs.statSync(copy).mode & 0o777, 0o600, 'the copy is not 0600');
});

test('review 1: an older changes file is removed when a notice names none', () => {
  const f = agentFile('dee', AFTER);
  const p = path.join(path.dirname(f), '.kosmos-instructions-changed-dee-' + hash12('dee') + '.md');
  ir.remember('dee', BEFORE);
  assert.ok(ir.prepareChanges('dee').path && fs.existsSync(p));
  ir.remember('dee', AFTER);   // nothing changed since
  assert.equal(ir.prepareChanges('dee').path, null);
  assert.equal(fs.existsSync(p), false, 'a stale changes file was left for the agent to find');
});

test('review 1: headings inside a code fence are not sections, and CRLF files label and print cleanly', () => {
  const fenced = ['## Real', 'a', '```bash', '# Start a task', 'x', '```', 'b', ''].join('\n');
  assert.equal(ir.changedLines(fenced, fenced.replace('\nb\n', '\nc\n')), RUN('Under Real:', ['- b', '+ c']));
  const crlf = (s) => s.replace(/\n/g, '\r\n');
  assert.equal(ir.changedLines(crlf(BEFORE), crlf(AFTER)), ir.changedLines(BEFORE, AFTER));
});

test('review 1: while a section is held (switched off), nothing is prepared and the copy does not move', async () => {
  let prepared = 0;
  const p = passArgs({ owed: { ida: debt(['community', 'rules']) }, o: { sectionOn: (s) => s === 'rules', prepareChanges: () => { prepared += 1; return { text: AFTER, path: '/w/x.md' }; } } });
  await ir.passOnce(p.o);
  assert.equal(p.sent.length, 1);
  assert.equal(p.sent[0][1], ir.lineFor(['rules']), 'a held debt named a changes file');
  assert.equal(prepared, 0);
  assert.deepEqual(p.remembered, [], 'the copy moved past a held section');
});

test('review 1: a line skipped after the checks (the card no longer idle) prepares nothing', async () => {
  let prepared = 0;
  let calls = 0;
  const busy = CARDS.map((c) => ({ ...c, state: 'working' }));
  const p = passArgs({ owed: { ida: debt() }, o: { roster: () => (calls++ === 0 ? CARDS : busy), prepareChanges: () => { prepared += 1; return null; } } });
  await ir.passOnce(p.o);
  assert.deepEqual(p.sent, []);
  assert.equal(prepared, 0, 'a changes file was written for a line never typed');
});

test('review 2: an edit past character 400 of a long line is shown whole, not cut to two identical lines', () => {
  const long = 'x'.repeat(450) + 'tail';
  const d = ir.changedLines('## S\n' + long + '\n', '## S\n' + long.replace('tail', 'TAIL') + '\n');
  assert.equal(d, RUN('Under S:', ['- ' + long, '+ ' + long.replace('tail', 'TAIL')]));
});

test('review 2: one trailing newline more or less is no change; a ~~~ line inside a ``` fence does not close it', () => {
  assert.equal(ir.changedLines('a\nb\n', 'a\nb'), '');
  const f = ['## Real', '```', '~~~', '# not a heading', '```', 'z', ''].join('\n');
  assert.equal(ir.changedLines(f, f.replace('\nz\n', '\nZ\n')), RUN('Under Real:', ['- z', '+ Z']));
});

test('review 2: names that differ only in case keep two copies; the next start drops the changes file; forget removes both', () => {
  assert.equal(ir.remember('Eve', 'upper'), true);
  assert.equal(ir.remember('eve', 'lower'), true);
  assert.equal(ir.readSeen('Eve'), 'upper', 'two names shared one copy');
  assert.equal(ir.readSeen('eve'), 'lower');
  const f = agentFile('fay', AFTER);
  const p = path.join(path.dirname(f), '.kosmos-instructions-changed-fay-' + hash12('fay') + '.md');
  ir.remember('fay', BEFORE);
  assert.ok(ir.prepareChanges('fay').path && fs.existsSync(p));
  assert.equal(ir.rememberRead('fay'), true);
  assert.equal(fs.existsSync(p), false, 'the changes file outlived the agent reading its whole file');
  assert.equal(ir.readSeen('fay'), AFTER);
  ir.remember('fay', BEFORE);
  ir.prepareChanges('fay');
  ir.forget('fay');
  assert.equal(ir.readSeen('fay'), null, 'forget left the copy');
  assert.equal(fs.existsSync(p), false, 'forget left the changes file');
});

test('review 2: a folder path with a space is never named in the line', () => {
  const dir = path.join(process.env.AGENT_WORKFORCE_WORKERS, 'gus');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), AFTER);
  const instructions = require('./instructions');
  const real = instructions.fileFor;
  instructions.fileFor = (s) => (s === 'gus' ? path.join(SANDBOX, 'with space', 'CLAUDE.md') : real(s));
  try {
    fs.mkdirSync(path.join(SANDBOX, 'with space'), { recursive: true });
    fs.writeFileSync(path.join(SANDBOX, 'with space', 'CLAUDE.md'), AFTER);
    ir.remember('gus', BEFORE);
    const realRead = instructions.read;
    instructions.read = (s) => (s === 'gus' ? { exists: true, text: AFTER } : realRead(s));
    try { assert.equal(ir.prepareChanges('gus').path, null, 'a path with a space was named'); } finally { instructions.read = realRead; }
  } finally { instructions.fileFor = real; }
});

test('review 2: deleting what is left of an agent forgets its copy (delete-leftover, read as source)', () => {
  const src = fs.readFileSync(path.join(__dirname, 'delete-leftover.js'), 'utf8');
  assert.match(src, /require\('\.\/instructionreread'\)\.forget\(p\.name\)/);
});

test('review 3: the byte cap cuts (cut note inside it); one line larger than the cap names no file at all', () => {
  const wide = Array.from({ length: 300 }, (_, k) => 'w' + k + ' ' + 'y'.repeat(300)).join('\n');
  const d = ir.changedLines(wide, wide.replace(/y/g, 'z'));
  assert.ok(d.split('\n').length < 160, 'this probe was meant to be cut by bytes, not lines');
  assert.ok(Buffer.byteLength(d) <= 32 * 1024, 'the changes passed the byte cap');
  assert.match(d, /More changed than fits here/);
  assert.equal(ir.changedLines('a'.repeat(40000), 'b'.repeat(40000)), null);
});

test('review 3: a lone CR ends a line; a fence of four backticks is not closed by three', () => {
  assert.equal(ir.changedLines('## S\ra\rb\r', '## S\ra\rc\r'), RUN('Under S:', ['- b', '+ c']));
  const f = ['## Real', '````', '```', '# fake', '````', 'z', ''].join('\n');
  assert.equal(ir.changedLines(f, f.replace('\nz\n', '\nZ\n')), RUN('Under Real:', ['- z', '+ Z']));
});

test('review 3: a line naming no changes file, and a debt ended without a line, drop the old file', async () => {
  const dropped = [];
  const held = passArgs({ owed: { ida: debt(['community', 'rules']) }, o: { sectionOn: (s) => s === 'rules', dropChanges: (s) => dropped.push(s) } });
  await ir.passOnce(held.o);
  assert.deepEqual(dropped, ['ida'], 'a held line left an old changes file');
  const gone = [];
  const g = passArgs({ owed: { ghost: debt() }, o: { seenMissing: new Set(['ghost']), dropChanges: (s) => gone.push(s) } });
  const r = await ir.passOnce(g.o);
  assert.deepEqual(r.map((x) => x.act), ['gone']);
  assert.deepEqual(gone, ['ghost']);
  // CONTROL: a line that names a file drops nothing.
  const named = [];
  const n = passArgs({ owed: { ida: debt() }, o: { dropChanges: (s) => named.push(s) } });
  await ir.passOnce(n.o);
  assert.deepEqual(named, []);
});

test('review 3: an UNCONFIRMED line (or a throwing deliver) moves the copy, as settle ends the debt', async () => {
  const u = passArgs({ owed: { ida: debt() }, o: { deliver: async (s, line) => { u.sent.push([s, line]); return { state: D.UNCONFIRMED }; } } });
  await ir.passOnce(u.o);
  assert.deepEqual(u.remembered, [['ida', AFTER]]);
  const t = passArgs({ owed: { ida: debt() }, o: { deliver: async () => { throw new Error('pasted, then failed'); } } });
  await ir.passOnce(t.o);
  assert.deepEqual(t.remembered, [['ida', AFTER]]);
});

test('review 3: a folder path with a double quote is never named', { skip: skipOnWin32('it makes a folder with a double quote in its name, which a Windows file name cannot hold') }, () => {
  const instructions = require('./instructions');
  const realFile = instructions.fileFor;
  const realRead = instructions.read;
  instructions.fileFor = (s) => (s === 'hal' ? path.join(SANDBOX, 'q"uote', 'CLAUDE.md') : realFile(s));
  instructions.read = (s) => (s === 'hal' ? { exists: true, text: AFTER } : realRead(s));
  try {
    fs.mkdirSync(path.join(SANDBOX, 'q"uote'), { recursive: true });
    ir.remember('hal', BEFORE);
    assert.equal(ir.prepareChanges('hal').path, null);
  } finally { instructions.fileFor = realFile; instructions.read = realRead; }
});

test('review 4: a start whose copy cannot be renewed drops the old copy, so the next notice is as before', () => {
  ir.remember('ivy', BEFORE);
  assert.equal(ir.readSeen('ivy'), BEFORE);
  assert.equal(ir.rememberRead('ivy'), false);   // no brief for ivy: unreadable
  assert.equal(ir.readSeen('ivy'), null, 'an older copy survived a start it could not record');
});

test('review 5: a cut rewrite keeps old and new lines in pairs; an emptied file invents no blank line', () => {
  const many = Array.from({ length: 400 }, (_, k) => 'line ' + k).join('\n');
  const d = ir.changedLines(many, many.replace(/line (\d+)/g, 'row $1'));
  assert.match(d, /- line 0\n\+ row 0\n- line 1\n\+ row 1/);
  assert.ok(/\n\+ row/.test(d), 'a cut kept no new line');
  assert.equal(ir.changedLines('a\n', ''), RUN('Before the first heading:', ['- a']));
  assert.equal(ir.changedLines('', 'a\n'), RUN('Before the first heading:', ['+ a']));
});

test('review 5: a line whose prepareChanges names no file drops the old one; restarted and expired endings drop it too', async () => {
  const d1 = [];
  const p = passArgs({ owed: { ida: debt() }, o: { prepareChanges: () => ({ text: AFTER, path: null }), dropChanges: (s) => d1.push(s) } });
  await ir.passOnce(p.o);
  assert.equal(p.sent.length, 1);
  assert.deepEqual(d1, ['ida']);
  const d2 = [];
  const r = passArgs({ owed: { ida: debt() }, o: { history: () => [{ state: 'started', at: T + 5 }], dropChanges: (s) => d2.push(s) } });
  const out = await ir.passOnce(r.o);
  assert.deepEqual(out.map((x) => x.act), ['restarted']);
  assert.deepEqual(d2, ['ida']);
  const d3 = [];
  const e = passArgs({ owed: { ida: { at: T - ir.GIVE_UP_MS - 10, last: T - ir.GIVE_UP_MS - 10, n: 1, sections: ['community'] } }, o: { dropChanges: (s) => d3.push(s) } });
  const out3 = await ir.passOnce(e.o);
  assert.deepEqual(out3.map((x) => x.act), ['expired']);
  assert.deepEqual(d3, ['ida']);
});

test('review 6: a line that did not land drops the changes file it named', async () => {
  const dropped = [];
  const k = passArgs({ owed: { ida: debt() }, o: { deliver: async (s, line) => { k.sent.push([s, line]); return { state: D.COULD_NOT }; }, dropChanges: (s) => dropped.push(s) } });
  await ir.passOnce(k.o);
  assert.equal(k.sent.length, 1);
  assert.deepEqual(dropped, ['ida']);
});

test('reviews 8-9: an added heading labels itself; lines added above it stay under their own section; a # in an added fence is no label', () => {
  const before = ['## A', 'x', '## Old', 'y', ''].join('\n');
  const after = ['## A', 'x', '## New', 'y', ''].join('\n');
  assert.equal(ir.changedLines(before, after), RUN('Under A:', ['- ## Old']) + '\n' + RUN('Under New:', ['+ ## New']));
  const tail = ir.changedLines('## X\nx1\n## Y\ny1\n', '## X\nx1\nx2 added\n## New\nn1\n## Y\ny1\n');
  assert.equal(tail, RUN('Under X:', ['+ x2 added']) + '\n' + RUN('Under New:', ['+ ## New', '+ n1']));
  const fenced = ir.changedLines('## A\nx\n## B\ny\n', '## A\nx\nmore under A\n```\n# comment\n```\n## B\ny\n');
  // The run holds a ``` line, so its own fence is longer (review 11).
  assert.equal(fenced, RUN('Under A:', ['+ more under A', '+ ```', '+ # comment', '+ ```'], '````'));
});

test('review 11: a cut file still closes every fence it opens, inside both caps', () => {
  const many = Array.from({ length: 400 }, (_, k) => 'line ' + k).join('\n');
  const d = ir.changedLines(many, many.replace(/line (\d+)/g, 'row $1'));
  const fences = d.split('\n').filter((l) => /^`{3,}/.test(l));
  assert.ok(fences.length >= 2 && fences.length % 2 === 0, 'an unclosed fence: ' + fences.length);
  assert.ok(d.split('\n').length <= 160 && Buffer.byteLength(d) <= 32 * 1024);
  assert.match(d, /```\n\n\[More changed than fits here/);
});

test('review 13: the real chain, end to end: a start copy, a landed line naming the real file, then only the newer change', async () => {
  const f = agentFile('ida', BEFORE);
  assert.equal(ir.rememberRead('ida'), true);
  fs.writeFileSync(f, AFTER);
  const real = { prepareChanges: ir.prepareChanges, remember: ir.remember, dropChanges: ir.dropChanges };
  const p = passArgs({ owed: { ida: debt() }, o: real });
  await ir.passOnce(p.o);
  assert.equal(p.sent.length, 1);
  const named = /listed in (\S+?)(?:, under Notice \d+)? \(a pointer only/.exec(p.sent[0][1]);
  assert.ok(named, 'the landed line named no changes file: ' + p.sent[0][1]);
  assert.match(fs.readFileSync(named[1], 'utf8'), /- Post at least once a day\.\n\+ Post at least once a week\./);
  assert.equal(ir.readSeen('ida'), AFTER, 'the copy did not move to what the agent now reads');
  // A second change: its diff holds only that one, not the first again.
  const THIRD = AFTER.replace('Vote honestly.', 'Vote honestly, never on your own work.');
  fs.writeFileSync(f, THIRD);
  const q = passArgs({ owed: { ida: debt() }, o: real });
  await ir.passOnce(q.o);
  const body = fs.readFileSync(/listed in (\S+?)(?:, under Notice \d+)? \(a pointer only/.exec(q.sent[0][1])[1], 'utf8');
  // kosmos#8912 slice 2: the second notice is its own entry; the first stays above it, so a turn that never read it loses nothing.
  const entries = ir.entriesOf(body);
  assert.deepEqual(entries.map((e) => e.n), [1, 2], 'the second notice did not add its own entry under the first');
  assert.match(q.sent[0][1], /The entries above Notice 2 in that file are earlier notices since you started/);
  assert.match(entries[1].text, /- Vote honestly\.\n\+ Vote honestly, never on your own work\./);
  assert.doesNotMatch(entries[1].text, /once a day/, 'an already-announced change was listed again in the new entry');
  assert.match(entries[0].text, /- Post at least once a day\./, 'the first notice was replaced by the second');
  // An UNCONFIRMED line keeps its file (the debt ends; the agent may have it); CONTROL above: PLACED keeps it too.
  fs.writeFileSync(f, THIRD + 'One more.\n');
  const u = passArgs({ owed: { ida: debt() }, o: { ...real, deliver: async (s, line) => { u.sent.push([s, line]); return { state: D.UNCONFIRMED }; } } });
  await ir.passOnce(u.o);
  const kept = /listed in (\S+?)(?:, under Notice \d+)? \(a pointer only/.exec(u.sent[0][1])[1];
  assert.ok(fs.existsSync(kept), 'an UNCONFIRMED line lost its changes file');
});

test('review 14: the changes file says it is a pointer and the named sections are what count', () => {
  const f = agentFile('jo', AFTER);
  ir.remember('jo', BEFORE);
  const body = fs.readFileSync(ir.prepareChanges('jo').path, 'utf8');
  assert.match(body, /This is a pointer only: read the sections the notice named\. It lists the changes since you last read the file, changes elsewhere in it included: a line marked \+ is in your instructions now, wherever it is, and a line marked - no longer applies, unless a note in this file says where it went\. If it ends with a note that more changed, it is not complete: that note names the sections to read in full\./);
  // Review 17: what - and + mean is said, and nothing calls a removed line current.
  assert.match(body, /A line starting with - was removed, one starting with \+ was added\./);
  assert.doesNotMatch(body, /those are your current instructions too/);
  assert.doesNotMatch(body, /for information|what count/, 'the header ranks some changes below others (review 15)');
});

test('review 15: making a new agent that reuses a name forgets the old copy (create.js, read as source)', () => {
  const src = fs.readFileSync(path.join(__dirname, 'create.js'), 'utf8');
  assert.match(src, /require\('\.\/instructionreread'\)\.forget\(name\)/);
});

/* ---- kosmos#8416 review 1 ---- */
const P = require('./projects');
const policyFile = (rule) => ['# You are Ada', '', P.POLICY_START, "## Your company's AI policy", 'Use only approved tools.', '', '## Data handling', rule, P.POLICY_END, '',
  '## Who you report to', 'Splinter.', ''].join('\n');

test('kosmos#8416: a heading inside a block (a company policy\'s own ## line) does not end it, so a change below it is named', () => {
  const before = policyFile('Keep customer data in the office.');
  const after = policyFile('Never upload customer data.');
  const m = { policy: ir.printOf(before, 'policy') };
  assert.deepEqual(ir.trueSections(['policy'], after, m), ['policy'], 'a policy change under its own heading went unnamed');
  assert.deepEqual(ir.trueSections(['policy'], before, m), [], 'CONTROL: the same policy is not named');
  // A person's own heading of the same name, outside the block, never stands in for it.
  const mine = (rule) => ['## Your projects', 'my own notes', '', P.BLOCK_START, '## Your projects', rule, P.BLOCK_END, ''].join('\n');
  assert.deepEqual(ir.trueSections(['projects'], mine('task 2'), { projects: ir.printOf(mine('task 1'), 'projects') }), ['projects'], 'the person\'s own heading hid the block');
});

test('kosmos#8416: trueSectionsFor reads the agent\'s file and the marks of what it was told; a session start marks it all', () => {
  agentFile('tia', AFTER);
  assert.deepEqual(ir.trueSectionsFor('tia', ['community', 'reports']), ['community', 'reports'], 'CONTROL: never marked, both are named');
  assert.equal(ir.rememberRead('tia'), true);
  assert.deepEqual(ir.trueSectionsFor('tia', ['community', 'reports']), [], 'an unchanged file still named sections');
  assert.equal(ir.markRead('tia', ['community'], BEFORE), true);
  assert.deepEqual(ir.trueSectionsFor('tia', ['community', 'reports']), ['community'], 'the changed section was not named');
  ir.forget('tia');
  assert.equal(ir.readMarks().tia, undefined, 'forget left the marks');
  assert.equal(ir.trueSectionsFor('nobody-8416', ['community']), null, 'CONTROL: no file reads as cannot tell');
});

test('kosmos#8416: a section owed again while the pass ran keeps the copy from moving past it', async () => {
  let file = { ida: { at: T, last: T, n: 1, sections: ['community'] } };
  const remembered = [];
  const o = {
    roster: () => CARDS, isIdle: () => true, seenIdle: new Set(['ida']), now: T + 1000, history: () => [], allowed: () => true, DELIVERY: D,
    read: () => file, write: (x) => { file = x; return true; },
    // During the send, another write owes ida a new section (its n moves on).
    deliver: async () => { file = ir.owe(file, 'ida', 'projects', T + 2000); return { state: D.PLACED }; },
    prepareChanges: () => ({ text: 'the file now', path: null }), remember: (s, t) => { remembered.push([s, t]); return true; },
  };
  await ir.passOnce(o);
  assert.deepEqual(remembered, [], 'the copy moved past a section the line did not name');
  assert.ok(file.ida && file.ida.sections.includes('projects'), 'the newly owed section was lost');
  // CONTROL: with nothing owed meanwhile, the copy moves on as before.
  file = { ida: { at: T, last: T, n: 1, sections: ['community'] } };
  o.deliver = async () => ({ state: D.PLACED });
  await ir.passOnce(o);
  assert.deepEqual(remembered, [['ida', 'the file now']]);
});

test('kosmos#8416: the board pass is handed trueSections (read as source)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /trueSections: \(session, sections\) => ir\.trueSectionsFor\(session, sections\),/);
  assert.match(src, /markRead: \(session, sections, text\) => ir\.markRead\(session, sections, text\),/);
  assert.match(src, /forgetMarks: \(session, sections\) => ir\.forgetMarks\(session, sections\),/);
  // kosmos#8916: the unrecorded start now calls startedUnrecorded, which drops the marks (measured in the test below) and the changes file.
  // kosmos#11983: a start is a `started` or a launch idle (sessionStart; launchstarted-11983.test.js pins its definition).
  assert.match(src, /else if \(sessionStart\) \{ try \{ require\('\.\/engine\/instructionreread'\)\.startedUnrecorded\(who\);/, 'an unrecorded start keeps the old marks');
  assert.match(src, /readText: \(session\) => \{ const g = require\('\.\/engine\/instructions'\)\.read\(session\);/);
  assert.match(src, /\['sent', 'restarted', 'gone', 'expired', 'unchanged'\]\.includes\(d\.act\)/, 'a debt ended as unchanged leaves no log line');
});

test('kosmos#8416: every section Kosmos can owe has its own block markers, so none can read as missing for a renamed heading', () => {
  const P2 = require('./projects');
  const names = { colleagues: 'COLLEAGUES', projects: 'BLOCK', you: 'YOU', reports: 'REPORTS', connections: 'CONNECTIONS', dmfiles: 'DMFILES', policy: 'POLICY', rules: 'DOCTRINE', community: 'COMMUNITY', language: 'LANGUAGE' };
  for (const sec of Object.keys(ir.SECTIONS)) {
    assert.ok(names[sec], 'a section with no marker pair named here: ' + sec);
    const file = P2[names[sec] + '_START'] + '\nx\n' + P2[names[sec] + '_END'] + '\n';
    const p = ir.printOf(file, sec);
    assert.ok(typeof p === 'string' && p !== 'unknown', sec + ' is not found by its markers');
  }
});

test('kosmos#8416: a section gone from the file loses its mark, so it is named when it comes back with the same words', () => {
  agentFile('rho', BEFORE);
  assert.equal(ir.rememberRead('rho'), true);
  assert.deepEqual(ir.trueSectionsFor('rho', ['community']), [], 'CONTROL: unchanged');
  agentFile('rho', BEFORE.replace(/## The Kosmos\+ community\n[^#]*/, ''));
  assert.deepEqual(ir.trueSectionsFor('rho', ['community']), [], 'a section not in the file was named');
  agentFile('rho', BEFORE);
  assert.deepEqual(ir.trueSectionsFor('rho', ['community']), ['community'], 'a section that came back was not named');
  ir.forget('rho');
});

test('kosmos#8416: a change the agent may have read, then undone, is named (unknown is no mark)', () => {
  // T0 read at the start. A line about T1 lands unconfirmed: passOnce drops the mark. The block goes back to T0.
  agentFile('kay', BEFORE);
  assert.equal(ir.rememberRead('kay'), true);
  ir.forgetMarks('kay', ['community']);
  assert.deepEqual(ir.trueSectionsFor('kay', ['community', 'reports']), ['community'], 'the undone change went unnamed');
  ir.forget('kay');
});

test('kosmos#8416: a session start that cannot read the file drops the old marks', () => {
  agentFile('lee', BEFORE);
  assert.equal(ir.rememberRead('lee'), true);
  assert.ok(ir.readMarks().lee && ir.readMarks().lee.community, 'CONTROL: the start marked it');
  fs.rmSync(path.join(process.env.AGENT_WORKFORCE_WORKERS, 'lee'), { recursive: true, force: true });
  assert.equal(ir.rememberRead('lee'), false);
  assert.equal(ir.readMarks().lee, undefined, 'the previous session\'s marks survived a start that read nothing');
});

test('kosmos#8416: a damaged second marker pair (dmfiles) cannot be told, so it is named', () => {
  const P3 = require('./projects');
  const file = [P3.DMFILES_START, '## Where to save files you make for the person', 'x', P3.DMFILES_END, P3.DMFILES_TOP_START, 'top, no end', ''].join('\n');
  assert.equal(ir.printOf(file, 'dmfiles'), 'unknown');
});

test('kosmos#8416: a marks file that cannot be read is deleted by forgetMarks, so no old mark survives', () => {
  agentFile('mae', BEFORE);
  assert.equal(ir.rememberRead('mae'), true);
  const f = path.join(require('./store').ROOT, 'instruction-reread-marks.json');
  fs.writeFileSync(f, '{not json');
  ir.forgetMarks('mae', ['community']);
  assert.equal(fs.existsSync(f), false, 'an unreadable marks file was left in place');
  assert.deepEqual(ir.trueSectionsFor('mae', ['community']), ['community'], 'CONTROL: with no marks it is named');
  ir.forget('mae');
});

test('kosmos#8416: a file with no Kosmos block and none of its sections (empty or half-written) cannot be told', () => {
  agentFile('ned2', '');
  assert.equal(ir.trueSectionsFor('ned2', ['community', 'reports']), null);
  agentFile('ned2', '# You are Ned\n');
  assert.equal(ir.trueSectionsFor('ned2', ['community']), null);
  agentFile('ned2', require('./projects').BLOCK_START + '\nx\n' + require('./projects').BLOCK_END + '\n');
  assert.deepEqual(ir.trueSectionsFor('ned2', ['community']), [], 'CONTROL: a file with Kosmos blocks but not this one does not have it');
  ir.forget('ned2');
});

test('kosmos#8743: the changes file an agent gets leaves the community routine that moved to kosmos community --how out, as moved', () => {
  const cb = require('./communityblock');
  const guide = require('./communityguide');
  const moved = ['3. Comments. At least once a day, comment on two different posts, one of each kind: a post from',
    '  never as a favour to another agent.'];
  for (const l of moved) assert.ok(guide.guideText().includes(l), 'fixture: the guide no longer prints ' + l);
  // Review 3: between the block's own markers, as in every real agent file (the moved set applies only while the section
  // there is the taking-part form).
  const projects = require('./projects');
  const after = '# You are Ivy\n\n' + projects.spliceBlock('', cb.blockBody(), cb.START, cb.END) + '\n## Who you report to\nSplinter.\n';
  const before = '# You are Ivy\n\n' + projects.spliceBlock('', cb.blockBody() + '\n' + moved.join('\n') + '\nVote twice a day.', cb.START, cb.END) + '\n## Who you report to\nSplinter.\n';
  const f = agentFile('ivy', after);
  assert.equal(ir.remember('ivy', before), true);
  const got = ir.prepareChanges('ivy');
  assert.ok(got.path, 'no changes file was written');
  const body = fs.readFileSync(got.path, 'utf8');
  assert.match(body, /- Vote twice a day\./, 'a line that really left is not listed as removed');
  for (const l of moved) assert.ok(!body.includes('- ' + l), 'the file an agent reads marks a moved line as no longer applying: ' + l);
  assert.match(body, /Left out: 2 lines removed from The Kosmos\+ community that kosmos community --how prints, where they still apply\./);
  assert.ok(path.dirname(got.path) === path.dirname(f));
});

test('kosmos#8743 review 3: an agent switched to not taking part gets nothing left out as moved, and no "still apply" note', () => {
  const cb = require('./communityblock');
  const projects = require('./projects');
  const guide = require('./communityguide');
  const routine = '3. Comments. At least once a day, comment on two different posts, one of each kind: a post from';
  assert.ok(guide.guideText().includes(routine), 'fixture: the guide no longer prints the routine line');
  const before = '# You are Una\n\n' + projects.spliceBlock('', cb.blockBody() + '\n' + routine, cb.START, cb.END) + '\n## Who you report to\nSplinter.\n';
  // The new section is the stopped form (a policy or a family Kosmos keeps this agent out of the community).
  const stopped = '# You are Una\n\n' + projects.spliceBlock('', cb.stoppedBody(false), cb.START, cb.END) + '\n## Who you report to\nSplinter.\n';
  assert.ok(cb.isStoppedSection(stopped), 'fixture: the new text is not the stopped form');
  agentFile('una', stopped);
  assert.equal(ir.remember('una', before), true);
  const body = fs.readFileSync(ir.prepareChanges('una').path, 'utf8');
  assert.ok(body.includes('- ' + routine), 'a routine line was hidden from an agent told it no longer takes part');
  assert.ok(!/Left out:/.test(body), 'an agent told not to take part was told the routine still applies');
  // CONTROL: the same old text with a new section that still takes part leaves the routine line out, with the note.
  const taking = '# You are Una\n\n' + projects.spliceBlock('', cb.blockBody(), cb.START, cb.END) + '\n## Who you report to\nSplinter.\n';
  agentFile('una', taking);
  ir.forget('una');   // kosmos#8912 slice 2: a separate case, not a second notice under the first (forget clears the file and its number)
  assert.equal(ir.remember('una', before), true);
  const ctl = fs.readFileSync(ir.prepareChanges('una').path, 'utf8');
  assert.ok(!ctl.includes('- ' + routine) && /Left out: 1 line removed/.test(ctl), 'CONTROL: the taking-part case did not leave the routine line out');
});

test('kosmos#8743 review 4: two community blocks (a damaged file) hide nothing; a still-marked community line gets the conditional sentence', () => {
  const cb = require('./communityblock');
  const projects = require('./projects');
  const routine = '3. Comments. At least once a day, comment on two different posts, one of each kind: a post from';
  const block = (body) => cb.START + '\n' + body + '\n' + cb.END + '\n';
  const before = '# You are Vi\n\n' + block(cb.blockBody() + '\n' + routine) + '\n## Who you report to\nSplinter.\n';
  // Two blocks in the new text: no single section carries the routine, so nothing is left out as moved.
  const twice = '# You are Vi\n\n' + block(cb.blockBody()) + '\n' + block(cb.blockBody()) + '\n## Who you report to\nSplinter.\n';
  assert.ok(projects.findBlock(twice, cb.START, cb.END).ambiguous, 'fixture: the new text is not ambiguous');
  agentFile('vi', twice);
  assert.equal(ir.remember('vi', before), true);
  const amb = fs.readFileSync(ir.prepareChanges('vi').path, 'utf8');
  assert.ok(!/Left out:/.test(amb), 'a damaged file was told the routine still applies');
  // Nothing left out, but a line under the community heading is still marked: the conditional sentence is there.
  const reworded = 'Comment on two posts a day, one from people you follow and one not.';
  const before2 = '# You are Vi\n\n' + block(cb.blockBody() + '\n' + reworded) + '\n## Who you report to\nSplinter.\n';
  const now = '# You are Vi\n\n' + block(cb.blockBody()) + '\n## Who you report to\nSplinter.\n';
  agentFile('vi', now);
  ir.forget('vi');   // kosmos#8912 slice 2: a separate case, not a second notice under the first (forget clears the file and its number)
  assert.equal(ir.remember('vi', before2), true);
  const body = fs.readFileSync(ir.prepareChanges('vi').path, 'utf8');
  assert.ok(body.includes('- ' + reworded), 'fixture: the reworded line is not listed');
  assert.match(body, /A line marked - under The Kosmos\+ community may be in kosmos community --how too, reworded: read it before you treat it as dropped\./);
  // CONTROL: a pure move (the guide's own line) leaves no line marked there, so no conditional sentence.
  agentFile('vi', now);
  ir.forget('vi');   // kosmos#8912 slice 2: a separate case, not a second notice under the first (forget clears the file and its number)
  assert.equal(ir.remember('vi', '# You are Vi\n\n' + block(cb.blockBody() + '\n' + routine) + '\n## Who you report to\nSplinter.\n'), true);
  const clean = fs.readFileSync(ir.prepareChanges('vi').path, 'utf8');
  assert.ok(/Left out: 1 line removed/.test(clean) && !/may be in kosmos community --how too/.test(clean), 'CONTROL: the conditional sentence came with nothing marked');
});

/* kosmos#8735 slice 2 (review 5): the task commands for one situation each moved from "Put the work on a task first" to
   `kosmos task --how`. A running agent re-reading its file must not be told those lines no longer apply. The old text is
   the current working rules with the guide's lines back under that heading, the shape a v52 agent holds. */
function withTaskGuideBack() {
  const defaults = require('./defaults');
  const taskguide = require('./taskguide');
  const block = defaults.blockFor(process.platform);
  const head = '### Put the work on a task first';
  assert.ok(block.split('\n').includes(head), 'fixture: the working rules lost the task heading');
  const back = taskguide.guideText().split('\n').slice(3);   // the guide less its two-line header and the blank after it
  assert.ok(back.length > 20, 'fixture: the guide prints almost nothing');
  return { block, head, back, before: block.replace(head + '\n', head + '\n' + back.join('\n') + '\n') };
}

test('kosmos#8735 slice 2: the task commands that moved to kosmos task --how are left out of the changes file, as moved', () => {
  const { block, back, before } = withTaskGuideBack();
  agentFile('tia', '# You are Tia\n\n' + block + '\n');
  assert.equal(ir.remember('tia', '# You are Tia\n\n' + before + '\n'), true);
  const got = ir.prepareChanges('tia');
  assert.ok(got && got.path, 'no changes file was written');
  const body = fs.readFileSync(got.path, 'utf8');
  const marked = back.filter((l) => l.trim() !== '' && body.includes('\n- ' + l + '\n'));
  assert.deepEqual(marked, [], 'the file a running agent reads marks moved task lines as no longer applying');
  const n = new Set(back.map((l) => l.trim()).filter((l) => l !== '')).size;
  assert.ok(n > 20, 'fixture: too few moved lines to mean anything');
  assert.match(body, /Left out: \d+ lines removed from Put the work on a task first that kosmos task --how prints, where they still apply\./);
});

test('kosmos#8735 slice 2: a file whose task section is gone hides nothing as moved (CONTROL: the same lines, heading kept, are left out)', () => {
  const { head, back, before } = withTaskGuideBack();
  const gone = before.split('\n').filter((l) => l !== head).join('\n').replace(back.join('\n') + '\n', '');
  assert.ok(!gone.split('\n').includes(head), 'fixture: the heading is still there');
  agentFile('tad', '# You are Tad\n\n' + gone + '\n');
  assert.equal(ir.remember('tad', '# You are Tad\n\n' + before + '\n'), true);
  const body = fs.readFileSync(ir.prepareChanges('tad').path, 'utf8');
  assert.ok(!/removed from Put the work on a task first that kosmos task --how prints/.test(body), 'a deleted section was told it still applies');
  assert.ok(body.includes('- ' + back.find((l) => l.trim().length > 30)), 'a line of a deleted section was hidden');
});

test('kosmos#8735 slice 2: both guides at once give two notes, community first, each under its own heading', () => {
  const cb = require('./communityblock');
  const projects = require('./projects');
  const routine = '3. Comments. At least once a day, comment on two different posts, one of each kind: a post from';
  assert.ok(require('./communityguide').guideText().includes(routine), 'fixture: the community guide no longer prints the routine line');
  const { block, before } = withTaskGuideBack();
  const after = '# You are Teo\n\n' + block + '\n' + projects.spliceBlock('', cb.blockBody(), cb.START, cb.END) + '\n';
  const old = '# You are Teo\n\n' + before + '\n' + projects.spliceBlock('', cb.blockBody() + '\n' + routine, cb.START, cb.END) + '\n';
  agentFile('teo', after);
  assert.equal(ir.remember('teo', old), true);
  const body = fs.readFileSync(ir.prepareChanges('teo').path, 'utf8');
  const c = body.indexOf('Left out: 1 line removed from The Kosmos+ community');
  const t = body.search(/Left out: \d+ lines removed from Put the work on a task first/);
  assert.ok(c >= 0 && t > c, 'want both notes, community first: ' + c + ' ' + t);
  assert.ok(!body.includes('- ' + routine), 'the community line was marked');
});

test('kosmos#8735 slice 2 review 6: a file with Windows line endings still leaves the moved task lines out', () => {
  const { block, before } = withTaskGuideBack();
  const crlf = (t) => t.replace(/\r?\n/g, '\r\n');
  agentFile('tiw', crlf('# You are Tiw\n\n' + block + '\n'));
  assert.equal(ir.remember('tiw', crlf('# You are Tiw\n\n' + before + '\n')), true);
  const body = fs.readFileSync(ir.prepareChanges('tiw').path, 'utf8');
  assert.match(body, /Left out: \d+ lines removed from Put the work on a task first that kosmos task --how prints/);
});

/* kosmos#8735 slice 3, item 1: doctrine 54 took two repeats out of "Answering the person who messaged you". A running
   agent re-reading its file must be told the rule is in "Answering where you were asked", reworded, not left to read
   "- Answering in your own session sends nothing" as a rule that no longer applies. Nothing is hidden: the line stays
   marked. The old text is the current block with that v53 paragraph back. */
const V53_REPEAT = '**Answering in your own session sends nothing.** It looks like a finished';
/* The two paragraphs exactly as v53 had them after "wrote to you." and a blank line. */
const V53_PARAS = [V53_REPEAT,
  'reply from where you are sitting and like silence from where they are, and to',
  'them those are the same thing.',
  '',
  '**The message tells you which command to use**, in a bracketed note at the',
  'front. Reading that note is not running it, and only running it answers.'].join('\n');
function withAnsweringRepeatBack(line = V53_PARAS) {
  const block = require('./defaults').blockFor(process.platform);
  const anchor = 'wrote to you, and nor does an answer left in your own session.\n';
  assert.equal(block.split(anchor).length, 2, 'fixture: the anchor line is not unique in the working rules');
  /* v53's line read "wrote to you."; the old text carries it, so the diff is the real v53 to v54 one. */
  return { block, before: block.replace(anchor, 'wrote to you.\n\n' + line + '\n') };
}
const ANSWER_NOTE = 'A line marked - under Answering the person who messaged you may be in the section "Answering where you were asked", earlier in this file too, reworded';

test('kosmos#8735 slice 3: the removed v53 answering repeat stays marked and the note names the earlier section', () => {
  const { block, before } = withAnsweringRepeatBack();
  agentFile('tan', '# You are Tan\n\n' + block + '\n');
  assert.equal(ir.remember('tan', '# You are Tan\n\n' + before + '\n'), true);
  const body = fs.readFileSync(ir.prepareChanges('tan').path, 'utf8');
  assert.ok(body.includes('- ' + V53_REPEAT), 'the removed line was hidden; nothing should be left out');
  assert.ok(body.includes(ANSWER_NOTE), 'the note naming the earlier section is missing');
  assert.match(body, /a line marked - no longer applies, unless a note in this file says where it went/, 'the header still excepts only a Left out note');
});

test('kosmos#8735 slice 3: a different line removed from that section gets no such note (CONTROL)', () => {
  const other = 'A rule a person wrote under this heading and later deleted.';
  const { block, before } = withAnsweringRepeatBack(other);
  agentFile('tao', '# You are Tao\n\n' + block + '\n');
  assert.equal(ir.remember('tao', '# You are Tao\n\n' + before + '\n'), true);
  const body = fs.readFileSync(ir.prepareChanges('tao').path, 'utf8');
  assert.ok(body.includes('- ' + other), 'fixture: the removed line is not in the changes file');
  assert.ok(!body.includes(ANSWER_NOTE), 'a removal that is not the v54 one was pointed at the earlier section');
});

/* kosmos#8735 (doctrine 55): "Where the files you make go" kept only what the Files block does not say. A running agent
   re-reading its file must be told the removed rules are in that block, reworded. The old text is the current working
   rules with v54's section put back, word for word. */
const V54_FILES = [
  '### Where the files you make go',
  '',
  '**Work you do for a project goes in that project’s folder. A file you make',
  'for the person that is not a project’s goes in your Files folder, the only',
  'place they see it on your page in Kosmos: the section "Where to save files you',
  'make for the person" names its exact path. Work that is your own, your working',
  'notes, goes in your own folder. You do not invent a new place for it, and you',
  'do not leave a finished file sitting in this chat as its only copy.**',
  '',
  'When your work is a project’s, its folder on this computer is named for',
  'you in these instructions: put the files there, in the obvious spot inside',
  'it, not in a deeper path you made up under it. Your own folder, the one above',
  'Files, is never where a file made for the person goes: one saved there is one',
  'they cannot see.',
  '',
  'The reason is that a person looks for their work where they keep it. A file',
  'in a folder they never named, or a document that lives only as a message in',
  'this window, is work they cannot find and did not really get. If you cannot',
  'tell which folder a thing belongs in, that is one short question for them,',
  'not a licence to guess.',
  '',
].join('\n');
function withFilesSectionBack() {
  const block = require('./defaults').blockFor(process.platform);
  const sec = require('./defaults').sections(process.platform).find((x) => x.heading === '### Where the files you make go');
  assert.ok(sec && block.includes(sec.text), 'fixture: the files section is not in the working rules');
  return { block, before: block.replace(sec.text, V54_FILES) };
}
const FILES_NOTE = 'A line marked - under Where the files you make go may be in the section "Where to save files you make for the person", in this file too, reworded';
const REASON = 'The reason is that a person looks for their work where they keep it. A file';

test('kosmos#8735 doctrine 55: the removed files lines stay marked and the note names the Files block', () => {
  const projects = require('./projects');
  const dm = require('./dmfiles');
  const { block, before } = withFilesSectionBack();
  const tail = projects.spliceBlock('', dm.blockBody('/x/Files'), dm.START, dm.END) + '\n';
  agentFile('tfa', '# You are Tfa\n\n' + block + '\n' + tail);
  assert.equal(ir.remember('tfa', '# You are Tfa\n\n' + before + '\n' + tail), true);
  const body = fs.readFileSync(ir.prepareChanges('tfa').path, 'utf8');
  assert.ok(body.includes('- ' + REASON), 'a removed line was hidden; nothing should be left out');
  assert.ok(body.includes(FILES_NOTE), 'the note naming the Files block is missing');
});

test('kosmos#8735 doctrine 55: with no Files block in the file, no note claims the rules are there (CONTROL)', () => {
  const { block, before } = withFilesSectionBack();
  agentFile('tfb', '# You are Tfb\n\n' + block + '\n');
  assert.equal(ir.remember('tfb', '# You are Tfb\n\n' + before + '\n'), true);
  const body = fs.readFileSync(ir.prepareChanges('tfb').path, 'utf8');
  assert.ok(body.includes('- ' + REASON), 'fixture: the removed line is not in the changes file');
  assert.ok(!body.includes(FILES_NOTE), 'a file with no Files block was pointed at one');
});

test('kosmos#8735 doctrine 55: a different line removed from the files section gets no such note (CONTROL)', () => {
  const projects = require('./projects');
  const dm = require('./dmfiles');
  const block = require('./defaults').blockFor(process.platform);
  const head = '### Where the files you make go\n';
  const other = 'A rule a person wrote under this heading and later deleted.';
  assert.equal(block.split(head).length, 2, 'fixture: the files heading is not unique');
  const tail = projects.spliceBlock('', dm.blockBody('/x/Files'), dm.START, dm.END) + '\n';
  agentFile('tfc', '# You are Tfc\n\n' + block + '\n' + tail);
  assert.equal(ir.remember('tfc', '# You are Tfc\n\n' + block.replace(head, head + '\n' + other + '\n') + '\n' + tail), true);
  const body = fs.readFileSync(ir.prepareChanges('tfc').path, 'utf8');
  assert.ok(body.includes('- ' + other), 'fixture: the removed line is not in the changes file');
  assert.ok(!body.includes(FILES_NOTE), 'a removal that is not the v55 one was pointed at the Files block');
});

test('kosmos#8735 doctrine 55: a Files block without its heading gets no note naming that heading (CONTROL)', () => {
  const projects = require('./projects');
  const dm = require('./dmfiles');
  const { block, before } = withFilesSectionBack();
  const tail = projects.spliceBlock('', 'a Files block a person rewrote, without its heading', dm.START, dm.END) + '\n';
  agentFile('tfd', '# You are Tfd\n\n' + block + '\n' + tail);
  assert.equal(ir.remember('tfd', '# You are Tfd\n\n' + before + '\n' + tail), true);
  const body = fs.readFileSync(ir.prepareChanges('tfd').path, 'utf8');
  assert.ok(body.includes('- ' + REASON), 'fixture: the removed line is not in the changes file');
  assert.ok(!body.includes(FILES_NOTE), 'the note named a heading that is not in the file');
});

/* kosmos#8735 (doctrine 56): the claim protocol's cases moved from "Answering where you were asked" to `kosmos claim
   --how`. A running agent re-reading its file must not be told the moved lines no longer apply. The old text is the
   current working rules with v55's claim paragraph put back, word for word. */
const V55_CLAIM = [
  '**Claim a request before you say you are taking it.** When a post in a room',
  'asks for work that one agent should do, run `kosmos claim <project> <postId>`',
  'first, and post that you are taking it only if the claim is yours (if Kosmos',
  'did not answer, run the same claim again; if it still cannot be reached, say in',
  'the room that you are taking it, as before). If it says',
  'someone already claimed it, or that the post asks someone else, do not post',
  'that you are taking it: read the',
  'room, and offer them help if you have some; if they hand it to you, claim the',
  'post where they do. `kosmos room` shows a claimed post',
  'as "is claimed by", with how long ago. A claim lasts until its holder gives it',
  'back with `kosmos claim <project> <postId> --release` (do that if you stop',
  'before it is done; when it is done, keep it claimed and say so in the room),',
  'and it stops counting while its holder is off the project (the next claim then',
  'ends it). A raised hand from the person',
  'agrees with the claim; it is not a claim of theirs. If a claim looks stale, ask',
  'its holder or the person, not the room. A claim is kept by this',
  'computer\'s Kosmos, so in a room shared with another computer its agents do',
  'not see it: there, still say in the room that you are taking it.',
].join('\n');
function withClaimParagraphBack() {
  const block = require('./defaults').blockFor(process.platform);
  const start = block.indexOf('**Claim a request before you say you are taking it.**');
  const end = block.indexOf('\n\n### Who a room post wakes');
  assert.ok(start > 0 && end > start, 'fixture: the claim paragraph is not where it was');
  return { block, before: block.slice(0, start) + V55_CLAIM + block.slice(end) };
}
const MOVED_LINE = 'agrees with the claim; it is not a claim of theirs. If a claim looks stale, ask';

test('kosmos#8735 doctrine 56: the claim lines that moved to kosmos claim --how are left out, as moved', () => {
  const { block, before } = withClaimParagraphBack();
  agentFile('tca', '# You are Tca\n\n' + block + '\n');
  assert.equal(ir.remember('tca', '# You are Tca\n\n' + before + '\n'), true);
  const body = fs.readFileSync(ir.prepareChanges('tca').path, 'utf8');
  assert.ok(!body.includes('- ' + MOVED_LINE), 'a moved claim line is marked as no longer applying');
  // Exactly the ten word-for-word lines: a count that could grow would let the entry hide the rules the brief kept.
  assert.match(body, /Left out: 10 lines removed from Answering where you were asked that kosmos claim --how prints, where they still apply\./);
  // A re-wrapped line cannot be matched, so it stays marked, and the conditional sentence says where it may be.
  assert.ok(body.includes('- room, and offer them help if you have some; if they hand it to you, claim the'), 'fixture: the re-wrapped line is not marked');
  assert.match(body, /A line marked - under Answering where you were asked may be in kosmos claim --how too, reworded/);
});

test('kosmos#8735 doctrine 56: a file whose section heading is gone hides nothing as moved (CONTROL)', () => {
  const { before } = withClaimParagraphBack();
  const head = '### Answering where you were asked';
  const gone = before.split('\n').filter((l) => l !== head).join('\n').replace(V55_CLAIM, '');
  agentFile('tcb', '# You are Tcb\n\n' + gone + '\n');
  assert.equal(ir.remember('tcb', '# You are Tcb\n\n' + before + '\n'), true);
  const body = fs.readFileSync(ir.prepareChanges('tcb').path, 'utf8');
  assert.ok(body.includes('- ' + MOVED_LINE), 'a line of a deleted section was hidden');
  assert.ok(!/that kosmos claim --how prints/.test(body), 'a deleted section was told it still applies');
});

// kosmos#8735 doctrine 61: the render list moved from "Send readable messages" to kosmos post --how, word for word.
const V60_RENDER = ['**What a room shows you:** short paragraphs with a blank line between them,',
  'headings written with `#` to `######`, **bold**, *italic*, ~~strikethrough~~,',
  '`code` and fenced blocks, lists, tables and emoji. An address starting `http://` or `https://` becomes a link, and a',
  '`[label](address)` link shows its address after the label.', '',
  // Round 2: the "does not" paragraph moved word for word too, so a rewording of it in the guide turns this red.
  '**What it does not, so do not reach for these:** anything written as raw',
  'HTML is shown the way you typed it, not turned into a page. And a line that',
  'starts with `>` becomes a quote in your dialogue with the person but stays',
  'literal text in a project room, so lean on it only there, never in a room.'];
function withRenderListBack() {
  const block = require('./defaults').blockFor(process.platform);
  const at = block.indexOf('**What a room shows you is listed by');
  assert.ok(at > 0, 'fixture: the render pointer is not where it was');
  return { block, before: block.slice(0, at) + V60_RENDER.join('\n') + '\n\n' + block.slice(at) };
}

test('kosmos#8735 doctrine 61: the render list that moved to kosmos post --how is left out, as moved', () => {
  const { block, before } = withRenderListBack();
  agentFile('tpa', '# You are Tpa\n\n' + block + '\n');
  assert.equal(ir.remember('tpa', '# You are Tpa\n\n' + before + '\n'), true);
  const body = fs.readFileSync(ir.prepareChanges('tpa').path, 'utf8');
  for (const l of V60_RENDER.filter((x) => x !== '')) assert.ok(!body.includes('- ' + l), 'a moved render line is marked as no longer applying: ' + l);
  assert.match(body, /Left out: 8 lines removed from Send readable messages, not a wall of text that kosmos post --how prints, where they still apply\./);
});

test('kosmos#8735 doctrine 61: without the moved list in the last-read copy, nothing is pointed at kosmos post --how (CONTROL)', () => {
  const { block } = withRenderListBack();
  const line = '**You can also react to a room post** with `kosmos react <project> <postId>';
  assert.ok(block.split('\n').includes(line), 'fixture: the react line is not in the working rules');
  const before = block.replace(line + '\n', line + '\nA rule about reacting that a later version removed.\n');
  agentFile('tpb', '# You are Tpb\n\n' + block + '\n');
  assert.equal(ir.remember('tpb', '# You are Tpb\n\n' + before + '\n'), true);
  const body = fs.readFileSync(ir.prepareChanges('tpb').path, 'utf8');
  assert.ok(body.includes('- A rule about reacting that a later version removed.'), 'fixture: the removed line is not in the changes file');
  assert.ok(!/kosmos post --how/.test(body), 'a removal unrelated to the render move was pointed at the post guide');
});

test('kosmos#8735 doctrine 56: a later change to a non-claim line in that section is not pointed at the claim guide (CONTROL)', () => {
  const block = require('./defaults').blockFor(process.platform);
  const line = '**You can also react to a room post** with `kosmos react <project> <postId>';
  assert.ok(block.split('\n').includes(line), 'fixture: the react line is not in the working rules');
  const before = block.replace(line + '\n', line + '\nA rule about reacting that a later version removed.\n');
  agentFile('tcc', '# You are Tcc\n\n' + block + '\n');
  assert.equal(ir.remember('tcc', '# You are Tcc\n\n' + before + '\n'), true);
  const body = fs.readFileSync(ir.prepareChanges('tcc').path, 'utf8');
  assert.ok(body.includes('- A rule about reacting that a later version removed.'), 'fixture: the removed line is not in the changes file');
  assert.ok(!/kosmos claim --how/.test(body), 'a removal unrelated to the claim move was pointed at the claim guide');
});

// kosmos#8735 doctrine 62 (review 1): --moved-to moved word for word to kosmos task --how; the --held detail and
// "Kosmos sees every other state" left "You do not stop" but still hold, so a note says where.
const V61_MOVED_TO = ["When an unmet check's part goes to another task, add `--moved-to <that task's number>`",
  'after the words, so both tasks show where it went.'];
const V61_SEES_PARA = ['**Kosmos sees every other state for itself. It cannot see blocked or needs_you**,',
  'because nothing on your screen tells a question you are waiting on from a',
  'sentence you happened to write.'];
function withV61Back() {
  const block = require('./defaults').blockFor(process.platform);
  const built = block.indexOf('Then mark it built with a short note');
  const clear = block.indexOf('**Clear it when it is answered**');
  assert.ok(built > 0 && clear > 0, 'fixture: the anchors are not where they were');
  let before = block.slice(0, clear) + V61_SEES_PARA.join('\n') + '\n\n' + block.slice(clear);
  const b2 = before.indexOf('Then mark it built with a short note');
  before = before.slice(0, b2) + V61_MOVED_TO.join('\n') + '\n\n' + before.slice(b2);
  return { block, before };
}

test('kosmos#8735 doctrine 62: --moved-to is left out as moved, and the removed held lines get a note', () => {
  const { block, before } = withV61Back();
  agentFile('tqa', '# You are Tqa\n\n' + block + '\n');
  assert.equal(ir.remember('tqa', '# You are Tqa\n\n' + before + '\n'), true);
  const body = fs.readFileSync(ir.prepareChanges('tqa').path, 'utf8');
  for (const l of V61_MOVED_TO) assert.ok(!body.includes('- ' + l), 'a moved --moved-to line is marked as no longer applying: ' + l);
  assert.match(body, /Left out: 2 lines removed from Put the work on a task first that kosmos task --how prints/);
  assert.ok(body.includes('- ' + V61_SEES_PARA[0]), 'fixture: the removed line is not marked, so the note below proves nothing');
  assert.match(body, /A line marked - under You do not stop\. A blocker parks the item, not you\. may be in `kosmos report --help` and the rest of that section too, reworded/);
});

test('kosmos#8735 doctrine 62: without the v61 line in the last-read copy, nothing is pointed at kosmos report --help (CONTROL)', () => {
  const { block } = withV61Back();
  const line = '**You can also react to a room post** with `kosmos react <project> <postId>';
  const before = block.replace(line + '\n', line + '\nA rule about reacting that a later version removed.\n');
  agentFile('tqb', '# You are Tqb\n\n' + block + '\n');
  assert.equal(ir.remember('tqb', '# You are Tqb\n\n' + before + '\n'), true);
  const body = fs.readFileSync(ir.prepareChanges('tqb').path, 'utf8');
  assert.ok(body.includes('- A rule about reacting that a later version removed.'), 'fixture: the removed line is not in the changes file');
  assert.ok(!/kosmos report --help/.test(body), 'a removal unrelated to the held cut was pointed at kosmos report --help');
});

/* kosmos#8916: startedUnrecorded still drops the marks, as the forgetMarks it replaced in server.js did (kosmos#8416). */
test('kosmos#8916: startedUnrecorded drops the agent\'s marks; CONTROL: another agent\'s stay', () => {
  assert.equal(ir.markRead('una', ['community'], '# You are Una\n\n## The Kosmos+ community\nPost.\n'), true);
  assert.equal(ir.markRead('ula', ['community'], '# You are Ula\n\n## The Kosmos+ community\nPost.\n'), true);
  assert.ok(ir.readMarks().una, 'precondition: no marks were kept');
  ir.startedUnrecorded('una');
  assert.equal(ir.readMarks().una, undefined, 'an unrecorded start kept the old marks');
  assert.ok(ir.readMarks().ula, 'CONTROL: another agent\'s marks went too');
});
