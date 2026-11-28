'use strict';
require('../test-support/tmpscope'); // kosmos#4273: this file's temp dirs, removed when it exits
/* #5153 slice 1: a closed task's change receipt, from its activity and the holding agent's Claude transcripts.
 *   node --test engine/receipt-5153.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/* Every root sandboxed before any require: receipt.js reads store, status, create and trust. */
const SB = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rc5153-')));
process.env.AGENT_WORKFORCE_DATA = path.join(SB, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SB, 'workers');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = path.join(SB, '.claude');
process.env.AGENT_WORKFORCE_HOME = SB;
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SB, 'LaunchAgents');
/* Slice 2: the Codex and Gemini homes fall under AGENT_WORKFORCE_HOME only when nothing else names them. */
for (const v of ['CODEX_HOME', 'AGENT_WORKFORCE_CODEX_HOME', 'GEMINI_CLI_HOME', 'AGENT_WORKFORCE_GEMINI_HOME', 'GROK_HOME', 'AGENT_WORKFORCE_GROK_HOME', 'AGENT_WORKFORCE_AGY_HOME']) delete process.env[v];
for (const d of ['data', 'workers', '.claude/projects']) fs.mkdirSync(path.join(SB, d), { recursive: true });

const receipt = require('./receipt');
const taskchat = require('./taskchat');
const store = require('./store');

const T = (hhmm) => `2026-10-01T${hhmm}:00.000Z`;
const ms = (hhmm) => Date.parse(T(hhmm));
let pn = 0;

/* A task's activity written with chosen times (taskchat.record stamps "now"). */
function activity(project, number, rows) {
  const file = taskchat.taskChatFile(project, number);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, rows.map((r) => JSON.stringify({ ...r, at: T(r.at) })).join('\n') + '\n');
}
function worker(name) {
  const dir = path.join(SB, 'workers', name);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
/* A Claude transcript folder for an agent's folder, named as Claude Code names it. */
function claudeDir(dir) {
  const d = path.join(SB, '.claude', 'projects', fs.realpathSync(dir).replace(/[^A-Za-z0-9]/g, '-'));
  fs.mkdirSync(d, { recursive: true });
  return d;
}
const assistant = (at, { id, model = 'claude-sonnet-5-5', usage, tools = [] }) => JSON.stringify({
  type: 'assistant', timestamp: T(at),
  message: { id, model, role: 'assistant', usage,
    content: tools.map((t) => ({ type: 'tool_use', id: t.id, name: t.name, input: t.input || {} })) },
});
/* A tool's result, as Claude Code writes it on a user row. */
const result = (at, id, isError = false) => JSON.stringify({ type: 'user', timestamp: T(at),
  message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, is_error: isError, content: isError ? 'failed' : 'ok' }] } });
const use = (i, o, cw = 0, cr = 0) => ({ input_tokens: i, output_tokens: o, cache_creation_input_tokens: cw, cache_read_input_tokens: cr });

test('holds: a hand-off ends one hold and starts the next; a close ends all; a put-back resumes the last holder', () => {
  const h = receipt.holdsFrom([
    { at: T('10:00'), kind: 'created', who: 'ann' },
    { at: T('11:00'), kind: 'assigned', partId: 1, who: 'bob' },
    { at: T('12:00'), kind: 'closed' },
    { at: T('13:00'), kind: 'reopened' },
    { at: T('14:00'), kind: 'closed' },
  ], ms('14:00'));
  assert.deepEqual(h, {
    ann: [{ from: ms('10:00'), to: ms('11:00') }],
    bob: [{ from: ms('11:00'), to: ms('12:00') }, { from: ms('13:00'), to: ms('14:00') }],
  });
});

test('holds: a second part added for the same agent overlaps its first and merges; a closed part ends its hold', () => {
  const h = receipt.holdsFrom([
    { at: T('10:00'), kind: 'created', who: 'ann' },
    { at: T('10:30'), kind: 'part-added', partId: 2, who: 'ann' },
    { at: T('11:00'), kind: 'part-closed', partId: 1 },
    { at: T('11:30'), kind: 'part-added', partId: 3, who: 'cy' },
    { at: T('12:00'), kind: 'closed' },
  ], ms('12:00'));
  assert.deepEqual(h.ann, [{ from: ms('10:00'), to: ms('12:00') }], 'part 2 kept ann holding after part 1 closed');
  assert.deepEqual(h.cy, [{ from: ms('11:30'), to: ms('12:00') }]);
});

test('holds: a part taken off its holder (assigned to nobody) ends the hold', () => {
  const h = receipt.holdsFrom([
    { at: T('10:00'), kind: 'created', who: 'ann' },
    { at: T('10:20'), kind: 'assigned', partId: 1, who: null },
    { at: T('12:00'), kind: 'closed' },
  ], ms('12:00'));
  assert.deepEqual(h, { ann: [{ from: ms('10:00'), to: ms('10:20') }] });
});

test('retries: put-backs and hand-offs to someone new; giving it back to an earlier holder is not a new hand-off', () => {
  assert.deepEqual(receipt.retriesFrom([
    { kind: 'created', who: 'ann' },
    { kind: 'assigned', partId: 1, who: 'bob' },
    { kind: 'assigned', partId: 1, who: 'ann' },
    { kind: 'closed' }, { kind: 'reopened' }, { kind: 'closed' },
  ]), { reopened: 1, handoffs: 1 });
});

test('a closed task: files, a command COUNT, tokens once per message, only inside each agent\'s hold; another provider is not guessed', async () => {
  const project = 'p' + (++pn);
  const ann = worker('ann');
  worker('bob');
  store.writeProfile('bob', { provider: 'openai' });   // a Codex agent
  activity(project, 1, [
    { at: '10:00', kind: 'created', who: 'ann' },
    { at: '11:00', kind: 'assigned', partId: 1, who: 'bob' },
    { at: '12:00', kind: 'closed' },
  ]);
  const d = claudeDir(ann);
  fs.writeFileSync(path.join(d, 's1.jsonl'), [
    JSON.stringify({ type: 'user', timestamp: T('10:01'), cwd: ann, message: { role: 'user', content: 'go' } }),
    assistant('10:05', { id: 'm1', usage: use(100, 50, 10, 1000), tools: [{ id: 't1', name: 'Edit', input: { file_path: path.join(ann, 'src/a.js') } }, { id: 't0', name: 'Bash', input: { command: 'make' } }] }),
    assistant('10:05', { id: 'm1', usage: use(100, 50, 10, 1000), tools: [{ id: 't1', name: 'Edit', input: { file_path: path.join(ann, 'src/a.js') } }, { id: 't0', name: 'Bash', input: { command: 'make' } }] }),   // the same message restated
    result('10:05', 't1'),
    assistant('10:06', { id: 'm2', usage: use(5, 5), tools: [{ id: 't2', name: 'Bash', input: { command: 'rm -rf secret' } }, { id: 't3', name: 'Bash', input: { command: 'ls' } }] }),
    assistant('10:07', { id: 'm3', model: '<synthetic>', usage: use(999, 999) }),
    assistant('10:08', { id: 'm6', usage: use(0, 1), tools: [{ id: 't6', name: 'Edit', input: { file_path: path.join(ann, 'refused.js') } }] }),
    result('10:08', 't6', true),   // the edit failed: it changed nothing
    assistant('10:09', { id: 'm7', usage: use(0, 1), tools: [{ id: 't7', name: 'Write', input: { file_path: path.join(ann, 'unanswered.js') } }] }),   // no result came back
    assistant('11:30', { id: 'm4', usage: use(7777, 7777), tools: [{ id: 't4', name: 'Write', input: { file_path: path.join(ann, 'late.js') } }] }),   // after ann's hold
    result('11:30', 't4'),
  ].join('\n') + '\n');
  fs.mkdirSync(path.join(d, 's1', 'subagents'), { recursive: true });
  fs.writeFileSync(path.join(d, 's1', 'subagents', 'agent-x.jsonl'),
    assistant('10:40', { id: 'm5', usage: use(1, 2), tools: [{ id: 't5', name: 'Write', input: { file_path: '/elsewhere/notes.md' } }] }) + '\n'
    + result('10:40', 't5') + '\n');

  const r = await receipt.forTask(project, { number: 1, closedAt: T('12:00') }, { now: ms('12:01') });
  assert.deepEqual(r.retries, { reopened: 0, handoffs: 1 });
  const a = r.agents.find((x) => x.who === 'ann');
  assert.equal(a.available, true);
  assert.deepEqual(a.files, [path.join('src', 'a.js'), '/elsewhere/notes.md'], 'edits that succeeded inside the hold, by path in the agent folder when inside it; not a failed or unanswered one');
  assert.equal(a.commands, 3, 'a count of commands, each tool call once though its message is restated');
  assert.ok(!JSON.stringify(r).includes('rm -rf'), 'never the text of a command');
  assert.deepEqual(a.models['claude-sonnet-5-5'], { input_tokens: 100 + 5 + 1, output_tokens: 50 + 5 + 2 + 1 + 1, cache_creation_input_tokens: 10, cache_read_input_tokens: 1000, rows: 5 });
  assert.equal(Object.keys(a.models).length, 1, 'a synthetic row is not a model');
  assert.equal(a.transcriptsWithWork, 2, 'the session and its subagent');
  assert.equal(a.folder, ann);
  const b = r.agents.find((x) => x.who === 'bob');
  // Slice 2 reads Codex: bob has no Codex sessions on this sandbox, so his receipt shows no work, never invented numbers.
  assert.deepEqual([b.available, b.provider, b.transcriptsWithWork, b.commands, b.models], [true, 'codex', 0, 0, {}]);
});

test('an open task has no receipt yet', async () => {
  assert.deepEqual(await receipt.forTask('px', { number: 1, closedAt: null }), { ready: false, because: 'open' });
  assert.deepEqual(await receipt.forTask('px', null), { ready: false, because: 'no-task' });
});

test('a receipt is kept once the close has settled, and worked out again when the task closes again', async () => {
  const project = 'p' + (++pn);
  const dee = worker('dee');
  activity(project, 1, [{ at: '10:00', kind: 'created', who: 'dee' }, { at: '12:00', kind: 'closed' }]);
  const f = path.join(claudeDir(dee), 's.jsonl');
  fs.writeFileSync(f, assistant('10:10', { id: 'd1', usage: use(10, 1), tools: [{ id: 'dt1', name: 'Bash' }] }) + '\n');
  const task = { number: 1, closedAt: T('12:00') };
  const kept = receipt.receiptFile(project, 1);

  await receipt.forTask(project, task, { now: ms('12:01') });
  assert.equal(fs.existsSync(kept), false, 'not kept in the minutes after the close: transcripts may still be written');
  const first = await receipt.forTask(project, task, { now: ms('12:00') + receipt.SETTLE_MS });
  assert.equal(fs.existsSync(kept), true);
  fs.appendFileSync(f, assistant('10:20', { id: 'd2', usage: use(10, 1), tools: [{ id: 'dt2', name: 'Bash' }] }) + '\n');
  assert.deepEqual(await receipt.forTask(project, task, { now: ms('13:00') }), first, 'read once, then kept');
  const again = await receipt.forTask(project, { number: 1, closedAt: T('12:30') }, { now: ms('13:00') });
  assert.equal(again.agents[0].commands, 2, 'a new close time is worked out again');
});

test('an agent with no Claude activity while it held the task says so rather than showing zeros', async () => {
  const project = 'p' + (++pn);
  const eve = worker('eve');
  activity(project, 1, [{ at: '10:00', kind: 'created', who: 'eve' }, { at: '11:00', kind: 'closed' }]);
  const f = path.join(claudeDir(eve), 'old.jsonl');
  fs.writeFileSync(f, assistant('10:30', { id: 'e1', usage: use(1, 1) }) + '\n');
  const before = new Date(ms('09:00'));
  fs.utimesSync(f, before, before);   // last written before the hold began: it cannot hold the hold's work
  const r = await receipt.forTask(project, { number: 1, closedAt: T('11:00') }, { now: ms('11:01') });
  assert.equal(r.agents[0].transcriptsWithWork, 0);
  assert.equal(r.agents[0].transcriptsRead, 0, 'a transcript last written before the hold is not read');
});

test('a task closed by closing its last part (no closedAt of its own) has a receipt, dated by that part\'s close', async () => {
  const project = 'p' + (++pn);
  const fay = worker('fay');
  activity(project, 1, [
    { at: '10:00', kind: 'created', who: 'fay' },
    { at: '11:00', kind: 'part-closed', partId: 1 },
    { at: '11:00', kind: 'closed' },
  ]);
  fs.writeFileSync(path.join(claudeDir(fay), 's.jsonl'), assistant('10:30', { id: 'f1', usage: use(3, 3), tools: [{ id: 'ft1', name: 'Bash' }] }) + '\n');
  const task = { number: 1, closedAt: null, parts: [{ id: 1, who: 'fay', closedAt: T('11:00') }] };
  assert.equal(receipt.closedAtOf(task), T('11:00'));
  const r = await receipt.forTask(project, task, { now: ms('11:01') });
  assert.equal(r.closedAt, T('11:00'));
  assert.equal(r.agents[0].commands, 1);
  assert.equal(receipt.closedAtOf({ number: 2, closedAt: null, parts: [{ id: 1, who: 'fay', closedAt: T('11:00') }, { id: 2, who: 'fay', closedAt: null }] }), null, 'a part still open: the task is open');
});

test('a part added while the task is closed is held from the put-back, not from when it was added', () => {
  const h = receipt.holdsFrom([
    { at: T('10:00'), kind: 'created', who: 'ann' },
    { at: T('11:00'), kind: 'closed' },
    { at: T('12:00'), kind: 'part-added', partId: 2, who: 'gus' },
    { at: T('13:00'), kind: 'reopened' },
    { at: T('14:00'), kind: 'closed' },
  ], ms('14:00'));
  assert.deepEqual(h.gus, [{ from: ms('13:00'), to: ms('14:00') }]);
});

test('a transcript that cannot be read through is shown as far as read but never kept', async (t) => {
  const project = 'p' + (++pn);
  const hal = worker('hal');
  activity(project, 1, [{ at: '10:00', kind: 'created', who: 'hal' }, { at: '11:00', kind: 'closed' }]);
  const d = claudeDir(hal);
  fs.writeFileSync(path.join(d, 'ok.jsonl'), assistant('10:10', { id: 'h1', usage: use(1, 1) }) + '\n');
  const locked = path.join(d, 'locked.jsonl');
  fs.writeFileSync(locked, assistant('10:20', { id: 'h2', usage: use(1, 1) }) + '\n');
  fs.chmodSync(locked, 0o000);
  /* Asked of the file, not of the host: where removing read permission does not stop a read (root, some file
     systems), this case cannot be set up, so it is skipped rather than passed. */
  let readable = false;
  try { fs.readFileSync(locked); readable = true; } catch { readable = false; }
  if (readable) { fs.chmodSync(locked, 0o600); t.skip('removing read permission does not stop a read here'); return; }
  try {
    const r = await receipt.forTask(project, { number: 1, closedAt: T('11:00') }, { now: ms('11:00') + receipt.SETTLE_MS });
    assert.equal(r.agents[0].complete, false);
    assert.equal(r.agents[0].models['claude-sonnet-5-5'].rows, 1, 'what could be read is shown');
    assert.equal(fs.existsSync(receipt.receiptFile(project, 1)), false, 'a partial read is not kept');
  } finally { fs.chmodSync(locked, 0o600); }
});

test('a tool result written in another transcript file still decides the edit, whichever file is read first', async () => {
  for (const [useFile, resultFile] of [['a.jsonl', 'b.jsonl'], ['b.jsonl', 'a.jsonl']]) {
    const project = 'p' + (++pn);
    const name = 'ivy' + pn;
    const ivy = worker(name);
    activity(project, 1, [{ at: '10:00', kind: 'created', who: name }, { at: '11:00', kind: 'closed' }]);
    const d = claudeDir(ivy);
    fs.writeFileSync(path.join(d, useFile), assistant('10:10', { id: 'i1', usage: use(1, 1), tools: [
      { id: 'it-ok', name: 'Edit', input: { file_path: path.join(ivy, 'kept.md') } },
      { id: 'it-bad', name: 'Edit', input: { file_path: path.join(ivy, 'failed.md') } }] }) + '\n');
    fs.writeFileSync(path.join(d, resultFile), result('10:10', 'it-ok') + '\n' + result('10:10', 'it-bad', true) + '\n');
    const r = await receipt.forTask(project, { number: 1, closedAt: T('11:00') }, { now: ms('11:01') });
    assert.deepEqual(r.agents[0].files, ['kept.md'], 'use in ' + useFile + ', results in ' + resultFile);
  }
});

test('two requests for one receipt at once share one reading; a different close time is its own', async () => {
  const project = 'p' + (++pn);
  const jo = worker('jo');
  activity(project, 1, [{ at: '10:00', kind: 'created', who: 'jo' }, { at: '11:00', kind: 'closed' }]);
  fs.writeFileSync(path.join(claudeDir(jo), 's.jsonl'), assistant('10:10', { id: 'j1', usage: use(1, 1) }) + '\n');
  const task = { number: 1, closedAt: T('11:00') };
  const a = receipt.forTask(project, task, { now: ms('11:01') });
  const b = receipt.forTask(project, task, { now: ms('11:01') });
  const c = receipt.forTask(project, { number: 1, closedAt: T('11:30') }, { now: ms('11:31') });
  assert.equal(a, b, 'the second request did not share the first');
  assert.notEqual(a, c);
  await Promise.all([a, b, c]);
  assert.notEqual(receipt.forTask(project, task, { now: ms('11:01') }), a, 'a finished reading is not kept in flight');
});

/* ---- slice 2: Codex and Gemini CLI agents ---- */
const jl = (rows) => rows.map((r) => JSON.stringify(r)).join('\n') + '\n';

test('a Codex agent: commands in its exec scripts, files from patches that completed, tokens by the running total, only its folder and holds', async () => {
  const project = 'p' + (++pn);
  const kay = worker('kay');
  store.writeProfile('kay', { provider: 'openai' });
  activity(project, 1, [{ at: '10:00', kind: 'created', who: 'kay' }, { at: '11:00', kind: 'closed' }]);
  const d = path.join(SB, '.codex', 'sessions', '2026', '10', '01');
  fs.mkdirSync(d, { recursive: true });
  const ev = (at, type, payload) => ({ timestamp: T(at), type, payload });
  const tc = (at, input, cached, output) => ev(at, 'event_msg', { type: 'token_count', info: { total_token_usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: output } } });
  const call = (at, id, src) => ev(at, 'response_item', { type: 'custom_tool_call', name: 'exec', call_id: id, input: src });
  const out = (at, id, text) => ev(at, 'response_item', { type: 'custom_tool_call_output', call_id: id, output: [{ type: 'input_text', text }] });
  /* #9263: the patch is a JavaScript string, so a backslash in a path (every Windows absolute one) is written escaped. */
  const patch = (...files) => 'const r = await tools.apply_patch({patch:"*** Begin Patch\\n' + files.map((f) => '*** ' + f.replace(/\\/g, '\\\\') + '\\n+x\\n').join('') + '*** End Patch"});';
  fs.writeFileSync(path.join(d, 'rollout-2026-10-01T10-00-00-kay.jsonl'), jl([
    ev('10:00', 'session_meta', { cwd: fs.realpathSync(kay) }),
    ev('10:00', 'turn_context', { model: 'gpt-5.6-sol' }),
    call('10:05', 'c1', 'await tools.exec_command({cmd:"rm -rf secret"}); await tools.exec_command({cmd:"ls"});'),
    out('10:05', 'c1', 'Script completed\nWall time 1 seconds'),
    /* #9263: a path with a backslash in it, as a Windows Codex writes one, read whole on any host. */
    call('10:10', 'c2', patch('Add File: ' + path.join(fs.realpathSync(kay), 'src/new.js'), 'Update File: notes.md', 'Update File: lib\\deep.js', 'Update File: .')),
    out('10:10', 'c2', 'Script completed\nWall time 1 seconds'),
    /* #9263: single-backslash paths (String.raw) cannot be trusted whole, so they are left out, never shown as `C:`,
       the folder (`\U`, `\t` and the like are escapes a path is not trusted to mean), or the `src` a raw `src\new.md`
       stops at. */
    call('10:12', 'c2b', 'await tools.apply_patch({patch:String.raw`*** Begin Patch\n*** Update File: C:\\Users\\kay\\cut.js\n+x\n*** Update File: C:\\tools.js\n+x\n*** Update File: src\\new.md\n+x\n*** End Patch`});'),
    out('10:12', 'c2b', 'Script completed\nWall time 1 seconds'),
    /* #9263: an ordinary escape in a quoted string is decoded; one that decodes to a control character (`\u0009`) is
       never a real file name, and a path naming the agent's own folder (`.`, in c2) is never listed as a file. */
    call('10:14', 'c2c', 'await tools.apply_patch({patch:"*** Begin Patch\\n*** Update File: it\\\'s.md\\n+x\\n*** Update File: tab\\u0009.md\\n+x\\n*** End Patch"});'),
    out('10:14', 'c2c', 'Script completed\nWall time 1 seconds'),
    /* #9314: a path ends at the quote that closes ITS string: a '-string or a backtick string that ends right after the
       path line reads the name without the quote, and a "-string still reads a name with an unescaped ' whole. */
    call('10:15', 'c2d', "await tools.apply_patch({patch:'*** Begin Patch\\n*** Update File: single.md'});"),
    out('10:15', 'c2d', 'Script completed\nWall time 1 seconds'),
    call('10:16', 'c2e', 'await tools.apply_patch(`*** Begin Patch\\n*** Update File: tick.md`);'),
    out('10:16', 'c2e', 'Script completed\nWall time 1 seconds'),
    call('10:17', 'c2f', 'await tools.apply_patch({patch:"*** Begin Patch\\n*** Update File: bo\'s.md\\n+x\\n*** End Patch"});'),
    out('10:17', 'c2f', 'Script completed\nWall time 1 seconds'),
    /* #9314: an escaped drive-letter absolute path, on every host (on Windows the src/new.js arm above is one too). */
    call('10:18', 'c2g', 'await tools.apply_patch({patch:"*** Begin Patch\\n*** Update File: C:\\\\Users\\\\kay\\\\drive.js\\n+x\\n*** End Patch"});'),
    out('10:18', 'c2g', 'Script completed\nWall time 1 seconds'),
    /* #9314: the quote is the one that opens the PATCH's own string (just before *** Begin Patch), so a quoted
       key before it does not decide it, two calls in one script each keep their own; a '-string patch passed by name (named.md) is read from its own
       literal, with its own quote. A patch built in literal pieces is read piece by piece (cat.md); one that holds a template's ${ is left out. */
    call('10:19', 'c2h', String.raw`await tools.apply_patch({'patch': "*** Begin Patch\n*** Update File: q'key.md\n+x\n*** End Patch"});`
      + String.raw` await tools.apply_patch({patch:'*** Begin Patch\n*** Update File: first.md\n+x\n*** End Patch'});`
      + String.raw` await tools.apply_patch({patch:"*** Begin Patch\n*** Update File: sec'ond.md\n+x\n*** End Patch"});`
      + String.raw` const p = '*** Begin Patch\n*** Update File: named.md'; await tools.apply_patch(p);`
      + String.raw` await tools.apply_patch({patch:"*** Begin Patch\n" + '*** Update File: cat.md' + "\n+x\n*** End Patch"});`
      + ' await tools.apply_patch({patch:`*** Begin Patch\\n*** Update File: $' + '{dir}/tpl.js\\n+x\\n*** End Patch`});'),
    out('10:19', 'c2h', 'Script completed\nWall time 1 seconds'),
    /* #9314: in a string whose quote is known, a ' then , or ) is part of the name, never "code". */
    call('10:19', 'c2j', String.raw`await tools.apply_patch({patch:"*** Begin Patch\n*** Update File: notes 'a', b.md\n+x\n*** End Patch"});`),
    out('10:19', 'c2j', 'Script completed\nWall time 1 seconds'),
    /* #9314: a patch string that opens with a newline still has its own quote found (`"\n*** Begin Patch`). */
    call('10:19', 'c2k', String.raw`await tools.apply_patch("\n*** Begin Patch\n*** Update File: nl 'a', b.md\n+x\n*** End Patch");`),
    out('10:19', 'c2k', 'Script completed\nWall time 1 seconds'),
    /* #9314: a header past the end of the string its Begin Patch opened (here a second, "-quoted piece) is read
       with the " main assumed, never cut at the first piece's quote (it would read `it`). */
    call('10:19', 'c2i', String.raw`await tools.apply_patch({patch:'*** Begin Patch\n' + "*** Update File: it's-split.md\n+x\n*** End Patch"});`),
    out('10:19', 'c2i', 'Script completed\nWall time 1 seconds'),
    call('10:20', 'c3', patch('Update File: refused.md')),
    out('10:20', 'c3', 'Script failed: patch did not apply'),
    tc('10:30', 1000, 400, 100),
    call('11:30', 'c4', 'await tools.exec_command({cmd:"late"});'),   // after the hold
    tc('11:30', 1500, 400, 150),
  ]));
  fs.writeFileSync(path.join(d, 'rollout-2026-10-01T10-00-00-other.jsonl'), jl([
    ev('10:00', 'session_meta', { cwd: '/somewhere/else' }),
    call('10:05', 'o1', 'await tools.exec_command({cmd:"x"});'),
    out('10:05', 'o1', 'Script completed'),
  ]));
  const r = await receipt.forTask(project, { number: 1, closedAt: T('11:00') }, { now: ms('11:01') });
  const a = r.agents[0];
  assert.deepEqual([a.provider, a.available, a.complete], ['codex', true, true]);
  assert.equal(a.commands, 2, 'two commands in the hold; not the late one, not another folder\'s');
  const drive = a.files.filter((f) => f.includes('drive.js'));
  assert.deepEqual(a.files.filter((f) => !drive.includes(f)), [path.join('src', 'new.js'), 'notes.md', 'lib\\deep.js', "it's.md", 'single.md', 'tick.md', "bo's.md",
    "q'key.md", 'first.md', "sec'ond.md", 'cat.md', 'named.md', "notes 'a', b.md", "nl 'a', b.md", "it's-split.md"],
    'only the patches that completed; a backslashed path read whole, a cut one left out (#9263); each path ends at its own string\'s quote (#9314)');
  // #9314: the drive-letter path is one file, read whole (its folders kept), however the host shows it.
  assert.equal(drive.length, 1, 'the escaped C:\\Users\\kay\\drive.js was read as one file: ' + JSON.stringify(a.files));
  assert.ok(/Users.kay.drive\.js$/.test(drive[0]), 'read whole, folders kept: ' + drive[0]);
  assert.ok(!a.files.some((f) => f === 'C:' || f === '.' || f === '' || path.resolve(fs.realpathSync(kay), f) === fs.realpathSync(kay)), 'never C: or the agent\'s own folder: ' + JSON.stringify(a.files));
  assert.ok(!a.files.includes('it'), 'a header past its Begin Patch string is not cut at that string\'s quote (#9314): ' + JSON.stringify(a.files));
  assert.deepEqual(a.models['gpt-5.6-sol'], { input_tokens: 600, output_tokens: 100, cache_creation_input_tokens: 0, cache_read_input_tokens: 400, rows: 1 });
  assert.equal(a.transcriptsWithWork, 1);
  assert.ok(!JSON.stringify(r).includes('rm -rf'), 'never the text of a command');
});

test('#9314: a one-line script of 32,000 headers, and 16,000 alternating escaped openers, are read in linear time', async () => {
  const project = 'p' + (++pn);
  const lin9314 = worker('lin9314');
  store.writeProfile('lin9314', { provider: 'openai' });
  activity(project, 1, [{ at: '10:00', kind: 'created', who: 'lin9314' }, { at: '11:00', kind: 'closed' }]);
  const d = path.join(SB, '.codex', 'sessions', '2026', '10', '01');
  fs.mkdirSync(d, { recursive: true });
  const ev = (at, type, payload) => ({ timestamp: T(at), type, payload });
  // No newline and no quote after the first header, so every later header sits inside the text the first path read.
  const src = 'await tools.apply_patch({patch:"*** Begin Patch ' + '*** Update File: x'.repeat(32000) + '"});';
  // The same with a newline after Begin Patch, so the first header is at a patch line's start and is read (review 1 of
  // slice 2: with the space it never matched, and the swallowed-header rule went untested).
  const srcNl = 'await tools.apply_patch({patch:"*** Begin Patch\\n' + '*** Update File: x'.repeat(32000) + '"});';
  /* Begin Patch openers that alternate between ' and " with every quote escaped, so no string closes. One cached
     close found each header's opener a miss and rescanned to the end (4,000 repeats 1.5 s, quadratic). */
  const alt = 'await tools.exec(' + String.raw`\'*** Begin Patch\n*** Update File: a\n\"*** Begin Patch\n*** Update File: a\n`.repeat(8000) + ');';
  fs.writeFileSync(path.join(d, 'rollout-2026-10-01T10-00-00-lin9314.jsonl'), jl([
    ev('10:00', 'session_meta', { cwd: fs.realpathSync(lin9314) }),
    ev('10:05', 'response_item', { type: 'custom_tool_call', name: 'exec', call_id: 'l1', input: src }),
    ev('10:05', 'response_item', { type: 'custom_tool_call_output', call_id: 'l1', output: [{ type: 'input_text', text: 'Script completed' }] }),
    ev('10:06', 'response_item', { type: 'custom_tool_call', name: 'exec', call_id: 'l2', input: alt + ' tools.apply_patch(x);' }),
    ev('10:06', 'response_item', { type: 'custom_tool_call_output', call_id: 'l2', output: [{ type: 'input_text', text: 'Script completed' }] }),
    ev('10:07', 'response_item', { type: 'custom_tool_call', name: 'exec', call_id: 'l3', input: srcNl }),
    ev('10:07', 'response_item', { type: 'custom_tool_call_output', call_id: 'l3', output: [{ type: 'input_text', text: 'Script completed' }] }),
  ]));
  const t0 = process.hrtime.bigint();
  const r = await receipt.forTask(project, { number: 1, closedAt: T('11:00') }, { now: ms('11:01') });
  const took = Number(process.hrtime.bigint() - t0) / 1e6;
  // Generous: the per-header rescan took 711 ms at 2,000 headers and ran out of memory at 32,000; linear is about 10 ms.
  assert.ok(took < 3000, 'reading the script took ' + Math.round(took) + ' ms');
  // The one path it reads swallows every later header (no line end between them), so it is no file name and is left out.
  assert.deepEqual(r.agents[0].files, [], 'no file from a path that swallowed further headers: ' + JSON.stringify(r.agents[0].files).slice(0, 200));
});

/* #9314: the cases from Baron Draxum's receiptquote-9314 (built in parallel and handed over), whose design this reader
   now uses: each tools.apply_patch( call's own string argument is read, and the rest of the script only for a call
   whose argument is not one literal string. Their own agent, so their expected list stands on its own. */
test('#9314: a Codex patch is read from its own apply_patch string (receiptquote-9314 cases)', async () => {
  const project = 'p' + (++pn);
  const bdx = worker('bdx9314');
  store.writeProfile('bdx9314', { provider: 'openai' });
  activity(project, 1, [{ at: '10:00', kind: 'created', who: 'bdx9314' }, { at: '11:00', kind: 'closed' }]);
  const d = path.join(SB, '.codex', 'sessions', '2026', '10', '01');
  fs.mkdirSync(d, { recursive: true });
  const ev = (at, type, payload) => ({ timestamp: T(at), type, payload });
  const call = (at, id, src) => ev(at, 'response_item', { type: 'custom_tool_call', name: 'exec', call_id: id, input: src });
  const out = (at, id, text) => ev(at, 'response_item', { type: 'custom_tool_call_output', call_id: id, output: [{ type: 'input_text', text }] });
  fs.writeFileSync(path.join(d, 'rollout-2026-10-01T10-00-00-bdx9314.jsonl'), jl([
    ev('10:00', 'session_meta', { cwd: fs.realpathSync(bdx) }),
    /* #9314: a path stops at the patch string's OWN quote. b2d is a single-quoted patch cut off with no End Patch line,
       its path last, so the closing quote sits right after the name; a ' inside a double-quoted patch (b2e) is part of
       the name. */
    call('10:16', 'b2d', "await tools.apply_patch({patch:'*** Begin Patch\\n*** Delete File: gone.md'});"),
    out('10:16', 'b2d', 'Script completed\nWall time 1 seconds'),
    call('10:17', 'b2e', 'await tools.apply_patch({patch:"*** Begin Patch\\n*** Update File: o\'k.md\\n+x\\n*** End Patch"});'),
    out('10:17', 'b2e', 'Script completed\nWall time 1 seconds'),
    /* #9314: a call's string may start with a newline; each patch in one script keeps its own quote (one quote for
       the whole script, the first one's, would read z.md as `z.md"});`); and a backtick
       patch's name may hold a ", and one holding ${ is an expression, not a name, so it is left out. */
    call('10:18', 'b2f', "await tools.apply_patch({patch:'\\n*** Begin Patch\\n*** Delete File: lead.md'}); await tools.apply_patch({patch:\"*** Begin Patch\\n*** Delete File: z.md\"});"),
    out('10:18', 'b2f', 'Script completed\nWall time 1 seconds'),
    call('10:19', 'b2g', 'await tools.apply_patch({patch:`*** Begin Patch\\n*** Delete File: b"c.md\\n*** Delete File: ${name}.md`});'),
    out('10:19', 'b2g', 'Script completed\nWall time 1 seconds'),
    /* #9314: only an apply_patch call's own string is read, so a shell heredoc's patch held elsewhere (here in a plain
       string, so the command count is unchanged) is not counted: h.md is not listed, hb.md is. */
    call('10:20', 'b2h', 'const sh = {cmd:"apply_patch <<\'EOF\'\\n*** Begin Patch\\n*** Update File: h.md\\n+x\\nEOF"}; await tools.apply_patch({patch:"*** Delete File: hb.md"});'),
    out('10:20', 'b2h', 'Script completed\nWall time 1 seconds'),
    /* #9314: a patch line that itself mentions '*** Begin Patch' or writes an apply_patch call (an agent editing code
       like this file) changes nothing (fake.md is not listed);
       a quote of another kind inside a backtick string is just a character; and a call whose argument is a variable falls back to
       reading the whole script. */
    call('10:21', 'b2i', 'await tools.apply_patch({patch:"*** Begin Patch\\n*** Update File: lib.js\\n+x = \'*** Begin Patch\'\\n+tools.apply_patch(\'*** Delete File: fake.md\')\\n*** Update File: q\'s.md\\n+y\\n*** End Patch"});'),
    out('10:21', 'b2i', 'Script completed\nWall time 1 seconds'),
    call('10:22', 'b2j', 'await tools.apply_patch({patch:`say \\"hi\\"\\n*** Begin Patch\\n*** Delete File: esc.md`});'),
    out('10:22', 'b2j', 'Script completed\nWall time 1 seconds'),
    call('10:23', 'b2k', 'const p = "*** Begin Patch\\n*** Delete File: v.md"; await tools.apply_patch({patch:p});'),
    out('10:23', 'b2k', 'Script completed\nWall time 1 seconds'),
    /* #9314: a variable call beside literal ones, and a concatenated patch, are still read (the rest of the script, as
       before), not dropped; the literal calls beside them (mixq.md single-quoted) still read from their own strings. */
    call('10:24', 'b2l', 'const p = "*** Begin Patch\\n*** Delete File: mixv.md"; await tools.apply_patch({patch:"*** Begin Patch\\n*** Delete File: mixl.md\\n*** End Patch"}); await tools.apply_patch({patch:\'*** Begin Patch\\n*** Delete File: mixq.md\'}); await tools.apply_patch({patch:p});'),
    out('10:24', 'b2l', 'Script completed\nWall time 1 seconds'),
    call('10:25', 'b2m', 'await tools.apply_patch({patch:"*** Begin Patch\\n" + "*** Delete File: cat.md\\n*** End Patch"});'),
    out('10:25', 'b2m', 'Script completed\nWall time 1 seconds'),
    /* #9314: a call whose key is quoted is read from its own string too. */
    call('10:26', 'b2n', 'await tools.apply_patch({"patch":\'*** Begin Patch\\n*** Delete File: qk.md\'});'),
    out('10:26', 'b2n', 'Script completed\nWall time 1 seconds'),
    /* #9314: a first member that is not the patch is not taken for it; an escaped delimiter quote inside a call's
       string does not end it (double and single quotes); and a string a cut-off script never closes is read to the end. */
    call('10:27', 'b2o', 'await tools.apply_patch({cwd:"x", patch:"*** Begin Patch\\n*** Delete File: cwd.md\\n*** End Patch"});'),
    out('10:27', 'b2o', 'Script completed\nWall time 1 seconds'),
    call('10:28', 'b2p', 'await tools.apply_patch({patch:"*** Begin Patch\\n*** Delete File: a\\"b.md\\n*** End Patch"}); await tools.apply_patch({patch:\'*** Begin Patch\\n*** Delete File: c\\\'d.md\'});'),
    out('10:28', 'b2p', 'Script completed\nWall time 1 seconds'),
    call('10:29', 'b2q', 'await tools.apply_patch({patch:"*** Begin Patch\\n*** Delete File: trunc.md'),
    out('10:29', 'b2q', 'Script completed\nWall time 1 seconds'),
    /* #9314 slice 2 review 1: a path that swallowed a second header lists nothing (it is no file name); a call whose first
       member is not the patch is read at its next member, a '-string included; a '-string name holding a " in a patch passed by name is read
       whole from its own literal, never cut at the "; and a concatenation after a long run of spaces is seen. */
    call('10:30', 'b2r', String.raw`await tools.apply_patch({patch:"*** Begin Patch\n*** Delete File: s1.md *** Delete File: s2.md\n*** End Patch"});`),
    out('10:30', 'b2r', 'Script completed\nWall time 1 seconds'),
    call('10:31', 'b2s', String.raw`await tools.apply_patch({cwd:'x', patch:'*** Begin Patch\n*** Delete File: cwd2.md'});`),
    out('10:31', 'b2s', 'Script completed\nWall time 1 seconds'),
    call('10:32', 'b2t', String.raw`const p = '*** Begin Patch\n*** Update File: a"b2.md\n+x\n*** End Patch'; await tools.apply_patch({patch:p});`),
    out('10:32', 'b2t', 'Script completed\nWall time 1 seconds'),
    call('10:33', 'b2u', String.raw`await tools.apply_patch({patch:"*** Begin Patch\n*** Delete File: f1.md\n"` + ' '.repeat(70) + String.raw`+ "*** Delete File: f2.md\n*** End Patch"});`),
    out('10:33', 'b2u', 'Script completed\nWall time 1 seconds'),
    /* #9314 slice 2 review 2: an indented template patch is read (its lines start with spaces); a name holding a quote
       and code characters in a patch passed by name is read whole from its own literal; and a shell heredoc beside a
       variable call does not lend its word's closing quote to the patch after it. */
    call('10:34', 'b2v', 'await tools.apply_patch(`\n  *** Begin Patch\n  *** Update File: indent.md\n  +y\n  *** End Patch`);'),
    out('10:34', 'b2v', 'Script completed\nWall time 1 seconds'),
    call('10:35', 'b2w', String.raw`const p = '*** Begin Patch\n*** Update File: x"}}_c.md\n+x\n*** End Patch'; await tools.apply_patch({patch:p});`),
    out('10:35', 'b2w', 'Script completed\nWall time 1 seconds'),
    call('10:36', 'b2x', String.raw`const sh = {cmd:"apply_patch <<'EOF'\n*** Begin Patch\n*** Update File: hd.md\n+x\nEOF"}; const q = "*** Begin Patch\n*** Delete File: qv.md"; await tools.apply_patch({patch:q});`),
    out('10:36', 'b2x', 'Script completed\nWall time 1 seconds'),
    /* #9314 slice 2 review 3: a header-shaped log string does not swallow a real header across a string read on its own
       (realn.md is listed), and a call written inside a patch held in a variable is not a call (fakev.md is not). */
    call('10:37', 'b2y', String.raw`console.log('*** Delete File: noisel.md'); await tools.apply_patch(p); await tools.apply_patch({patch:'*** Begin Patch\n' + '*** Delete File: realn.md\n*** End Patch'});`),
    out('10:37', 'b2y', 'Script completed\nWall time 1 seconds'),
    call('10:38', 'b2z', String.raw`const p = "*** Begin Patch\n*** Update File: libv.js\n+tools.apply_patch('*** Delete File: fakev.md')\n*** Delete File: realv.md"; await tools.apply_patch(p);`),
    out('10:38', 'b2z', 'Script completed\nWall time 1 seconds'),
    /* #9314 slice 2 review 4: a literal piece concatenated after the patch (`+ "\n"`) is read as a piece, so the
       whole-script reading is not turned on and a log string's header (decoy.md) is not listed. */
    call('10:39', 'b3a', String.raw`console.log("*** Add File: decoy.md"); await tools.apply_patch('*** Begin Patch\n*** Update File: tail.md\n+x\n*** End Patch' + "\n");`),
    out('10:39', 'b3a', 'Script completed\nWall time 1 seconds'),
    /* #9314 slice 2 review 5: a call written as added-line text in a concatenated patch is not a call, whether the first
       piece is a literal Begin Patch or a variable (fakec.md and fakeh.md are not listed); and three guards pinned: a
       member with no header is skipped for the next (nm.md, not the log's decoyz.md); a path that ran on into code is
       left out (nothing with `await` in it); a stop at the assumed " is not a cut (never `a`). */
    call('10:40', 'b3b', String.raw`await tools.apply_patch({patch:"*** Begin Patch\n" + "*** Update File: realc.md\n+tools.apply_patch('*** Delete File: fakec.md')\n"});`),
    out('10:40', 'b3b', 'Script completed\nWall time 1 seconds'),
    call('10:41', 'b3c', String.raw`const h0 = "*** Begin Patch\n"; await tools.apply_patch({patch:h0 + "*** Update File: realh.md\n+tools.apply_patch('*** Delete File: fakeh.md')\n"});`),
    out('10:41', 'b3c', 'Script completed\nWall time 1 seconds'),
    call('10:42', 'b3d', String.raw`console.log("*** Delete File: decoyz.md"); await tools.apply_patch({cwd:"x", patch:'*** Delete File: nm.md'});`),
    out('10:42', 'b3d', 'Script completed\nWall time 1 seconds'),
    call('10:43', 'b3e', String.raw`const p = "*** Begin Patch\n" + '*** Delete File: r.md'; await tools.apply_patch(p);`),
    out('10:43', 'b3e', 'Script completed\nWall time 1 seconds'),
    call('10:44', 'b3f', String.raw`const h = "*** Begin Patch\n"; const p2 = h + '*** Delete File: a"bq.md\n*** End Patch'; await tools.apply_patch(p2);`),
    out('10:44', 'b3f', 'Script completed\nWall time 1 seconds'),
    /* #9314 slice 2 review 7: a quote that never opened a string (here in a comment) does not run on into a later real
       call's string and drop it: it's9.md is read whole, never `it`. */
    call('10:45', 'b3g', "// the text starts '*** Begin Patch\nawait tools.apply_patch(p);\nawait tools.apply_patch({patch:\"*** Begin Patch\\n*** Delete File: it's9.md\\n*** Delete File: two9.md\\n*** End Patch\"});"),
    out('10:45', 'b3g', 'Script completed\nWall time 1 seconds'),
    // #9314 slice 2 review 8: a call with more than 16 object members still has its patch read (m17.md).
    call('10:46', 'b3h', 'await tools.apply_patch({' + Array.from({ length: 17 }, (_, i) => 'k' + i + ':"v",').join('') + 'patch:"*** Begin Patch\\n*** Add File: m17.md\\n+x\\n*** End Patch"});'),
    out('10:46', 'b3h', 'Script completed\nWall time 1 seconds'),
  ]));
  const r = await receipt.forTask(project, { number: 1, closedAt: T('11:00') }, { now: ms('11:01') });
  // r.md (b3e) and a"bq.md (b3f) are real files both readers leave out; they are not pinned, so a reader that recovers
  // them stays green (their guards are the negative assertion below).
  assert.deepEqual(r.agents[0].files.filter((f) => f !== 'r.md' && f !== 'a"bq.md'), ['gone.md', "o'k.md", 'lead.md', 'z.md', 'b"c.md', 'hb.md', 'lib.js', "q's.md", 'esc.md', 'v.md',
    'mixl.md', 'mixq.md', 'mixv.md', 'cat.md', 'qk.md', 'cwd.md', 'a"b.md', "c'd.md", 'trunc.md',
    'cwd2.md', 'a"b2.md', 'f1.md', 'f2.md', 'indent.md', 'x"}}_c.md', 'qv.md', 'hd.md', 'realn.md', 'libv.js', 'realv.md', 'tail.md', 'realc.md', 'realh.md', 'nm.md', "it's9.md", 'two9.md', 'm17.md'], 'each path stops at its own patch string\'s quote (#9314)');
  assert.ok(!r.agents[0].files.some((f) => /fake[ch]\.md|decoyz|await/.test(f)), 'a call inside a patch, a decoy or a run-on was listed: ' + JSON.stringify(r.agents[0].files));
  assert.ok(!r.agents[0].files.some((f) => f === 'a' || f === 'x' || f.includes('s1.md') || f.includes('s2.md') || /["'`]\}?\)\s*;/.test(f)), 'a cut, swallowed or run-on name (a quote, then `);` or `});`) was listed: ' + JSON.stringify(r.agents[0].files));
});

test('a Gemini CLI agent: a reply written twice counts once, an edit counts only when it succeeded', async () => {
  const project = 'p' + (++pn);
  const lu = worker('lu');
  store.writeProfile('lu', { provider: 'google' });
  activity(project, 1, [{ at: '10:00', kind: 'created', who: 'lu' }, { at: '11:00', kind: 'closed' }]);
  const slug = path.join(SB, '.gemini', 'tmp', 'lu-slug');
  fs.mkdirSync(path.join(slug, 'chats'), { recursive: true });
  fs.writeFileSync(path.join(slug, '.project_root'), fs.realpathSync(lu) + '\n');
  const msg = (status) => ({ id: 'g1', type: 'gemini', timestamp: T('10:15'), model: 'gemini-3.8-flash',
    tokens: { input: 300, output: 20, cached: 100, thoughts: 5, tool: 0 },
    toolCalls: [
      { id: 't-sh', name: 'run_shell_command', args: { command: 'secret stuff' }, status: 'success', timestamp: T('10:15') },
      { id: 't-w', name: 'write_file', args: { file_path: path.join(fs.realpathSync(lu), 'out.md') }, status, timestamp: T('10:15') },
      { id: 't-r', name: 'replace', args: { file_path: path.join(fs.realpathSync(lu), 'bad.md') }, status: 'error', timestamp: T('10:15') },
    ] });
  fs.writeFileSync(path.join(slug, 'chats', 'session-1.jsonl'), jl([msg('executing'), { $set: { messages: [msg('success')] } }]));
  const r = await receipt.forTask(project, { number: 1, closedAt: T('11:00') }, { now: ms('11:01') });
  const a = r.agents[0];
  assert.deepEqual([a.provider, a.available, a.complete], ['gemini', true, true]);
  assert.equal(a.commands, 1, 'the same call written twice is one command');
  assert.deepEqual(a.files, ['out.md'], 'the write that ended in success; not the failed replace');
  assert.deepEqual(a.models['gemini-3.8-flash'], { input_tokens: 200, output_tokens: 25, cache_creation_input_tokens: 0, cache_read_input_tokens: 100, rows: 1 });
  assert.ok(!JSON.stringify(r).includes('secret stuff'));
});

test('a Grok agent is still not read (not in this slice), never a guessed zero', async () => {
  const project = 'p' + (++pn);
  worker('mo');
  store.writeProfile('mo', { provider: 'xai' });
  activity(project, 1, [{ at: '10:00', kind: 'created', who: 'mo' }, { at: '11:00', kind: 'closed' }]);
  const a = (await receipt.forTask(project, { number: 1, closedAt: T('11:00') }, { now: ms('11:01') })).agents[0];
  assert.deepEqual([a.provider, a.available, a.because, a.models], ['grok', false, 'provider', undefined]);
});

test('a forked Codex session: the parent\'s replayed calls are not this hold\'s; calls after the fork are', async () => {
  const project = 'p' + (++pn);
  const nia = worker('nia');
  store.writeProfile('nia', { provider: 'openai' });
  activity(project, 1, [{ at: '09:00', kind: 'created', who: 'nia' }, { at: '11:00', kind: 'closed' }]);
  const d = path.join(SB, '.codex', 'sessions', '2026', '10', '01');
  fs.mkdirSync(d, { recursive: true });
  const ev = (at, type, payload) => ({ timestamp: T(at), type, payload });
  const call = (at, id) => ev(at, 'response_item', { type: 'custom_tool_call', name: 'exec', call_id: id, input: 'await tools.exec_command({cmd:"x"});' });
  const tc = (at, i, o) => ev(at, 'event_msg', { type: 'token_count', info: { total_token_usage: { input_tokens: i, cached_input_tokens: 0, output_tokens: o } } });
  fs.writeFileSync(path.join(d, 'rollout-2026-10-01T10-30-00-nia.jsonl'), jl([
    ev('10:30', 'session_meta', { cwd: fs.realpathSync(nia), forked_from_id: 'parent', timestamp: T('10:30') }),
    call('09:30', 'parent-1'),            // replayed from the parent, stamped before the fork
    call('10:20', 'parent-2'),            // replayed, still stamped before the fork; the replay carries no total
    call('10:40', 'own-1'),               // after the fork, BEFORE this file's first post-fork total
    tc('10:41', 700, 70),
  ]));
  const a = (await receipt.forTask(project, { number: 1, closedAt: T('11:00') }, { now: ms('11:01') })).agents[0];
  assert.equal(a.commands, 1, 'only the call made after the fork: not a replayed one, and not dropped for coming before a total');
});

test('a receipt kept by slice 1 with no Codex or Gemini agent is kept as it was, not worked out again', async () => {
  const project = 'p' + (++pn);
  worker('oz');
  activity(project, 1, [{ at: '10:00', kind: 'created', who: 'oz' }, { at: '11:00', kind: 'closed' }]);
  const kept = { version: 1, closedAt: T('11:00'), retries: { reopened: 0, handoffs: 0 },
    agents: [{ who: 'oz', provider: 'claude', available: true, commands: 7, files: ['a.md'], models: {}, transcriptsWithWork: 1 }] };
  const f = receipt.receiptFile(project, 1);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(kept));
  assert.equal((await receipt.forTask(project, { number: 1, closedAt: T('11:00') }, { now: ms('12:00') })).agents[0].commands, 7,
    'a good slice 1 receipt was thrown away (its transcripts may be gone)');
  kept.agents[0] = { who: 'oz', provider: 'codex', available: false, because: 'provider' };   // one slice 2 can now read
  fs.writeFileSync(f, JSON.stringify(kept));
  assert.equal((await receipt.forTask(project, { number: 1, closedAt: T('11:00') }, { now: ms('12:00') })).agents[0].available, true);
});

/* kosmos#6842: a pr-link row as Claude Code writes it when a session acts on a pull request (opens, comments on or
   merges it), repeated on that session's later turns. */
const prLink = (at, repo, number, session = 's', url = `https://github.com/${repo}/pull/${number}`) =>
  JSON.stringify({ type: 'pr-link', timestamp: T(at), sessionId: session, prNumber: number, prRepository: repo, prUrl: url });

test('#6842: the pull requests an agent worked on while it held the task: a session\'s first row for a PR, inside a hold', async () => {
  const project = 'p' + (++pn);
  const pia = worker('pia');
  activity(project, 1, [{ at: '10:00', kind: 'created', who: 'pia' }, { at: '11:00', kind: 'closed' }]);
  const d = claudeDir(pia);
  // A PR opened earlier in another session (whose file is read: it was written to after the hold began), then acted on
  // in this session during the hold: worked on in the hold. Its earliest row overall is before the hold, so only the
  // per-session first row lists it.
  fs.writeFileSync(path.join(d, 'other-session.jsonl'), prLink('09:30', 'acme/app', 7, 'other') + '\n');
  fs.writeFileSync(path.join(d, 's.jsonl'), [
    prLink('09:50', 'acme/app', 40),   // this session acted on #40 before the hold ...
    assistant('10:05', { id: 'p1', usage: use(1, 1) }),
    prLink('10:06', 'acme/app', 7),
    prLink('10:10', 'acme/app', 40),   // ... and only carries it forward on later turns: not this task's
    prLink('10:20', 'acme/app', 12),
    prLink('10:21', 'acme/app', 12),   // a later turn repeats it: one PR
    prLink('10:30', 'acme/relay', 3, 's', 'https://evil.example/acme/relay/pull/3'),   // a URL that is not this PR's: no link
    prLink('10:31', 'not a repo', 4),
    JSON.stringify({ type: 'pr-link', timestamp: T('10:32'), sessionId: 's', prRepository: 'acme/app', prNumber: '5' }),   // a number as text
    prLink('11:30', 'acme/app', 99),   // after the hold
  ].join('\n') + '\n');
  // A second session acts on #12 later in the same hold (a merge after the open): still one #12, at the earlier time.
  fs.writeFileSync(path.join(d, 'merge-session.jsonl'), prLink('10:50', 'acme/app', 12, 'merger') + '\n');
  // Rows with no sessionId are keyed by their file: #8 first acted on in one such file before the hold, and in another
  // inside it, is listed (a key shared by every such row would see only the earlier act).
  const noSession = (at, number) => JSON.stringify({ type: 'pr-link', timestamp: T(at), prRepository: 'acme/app', prNumber: number, prUrl: `https://github.com/acme/app/pull/${number}` });
  fs.writeFileSync(path.join(d, 'no-session-a.jsonl'), noSession('09:40', 8) + '\n');
  fs.writeFileSync(path.join(d, 'no-session-b.jsonl'), noSession('10:55', 8) + '\n');
  const r = await receipt.forTask(project, { number: 1, closedAt: T('11:00') }, { now: ms('11:01') });
  const a = r.agents[0];
  assert.equal(r.version, 3);
  assert.deepEqual(a.prs, [
    { repo: 'acme/app', number: 7, url: 'https://github.com/acme/app/pull/7' },
    { repo: 'acme/app', number: 12, url: 'https://github.com/acme/app/pull/12' },
    { repo: 'acme/relay', number: 3, url: null },
    { repo: 'acme/app', number: 8, url: 'https://github.com/acme/app/pull/8' },
  ], 'a session\'s first row inside the hold, once each, in order; not #40 (carried forward), #99 (after) or malformed rows');
  assert.equal(a.prsMore, 0);
});

test('#6842: at most 20 pull requests are listed, oldest first, and the rest are counted', async () => {
  const project = 'p' + (++pn);
  const max = worker('max');
  activity(project, 1, [{ at: '10:00', kind: 'created', who: 'max' }, { at: '11:00', kind: 'closed' }]);
  const rows = [];
  for (let n = 1; n <= 23; n++) rows.push(prLink('10:' + String(n + 10).padStart(2, '0'), 'acme/app', n));
  fs.writeFileSync(path.join(claudeDir(max), 's.jsonl'), rows.join('\n') + '\n');
  const a = (await receipt.forTask(project, { number: 1, closedAt: T('11:00') }, { now: ms('11:01') })).agents[0];
  assert.deepEqual(a.prs.map((p) => p.number), Array.from({ length: 20 }, (_, i) => i + 1));
  assert.equal(a.prsMore, 3);
});

test('#6842: a version 2 receipt is kept as it was (no prs), never worked out again', async () => {
  const project = 'p' + (++pn);
  worker('vic');
  activity(project, 1, [{ at: '10:00', kind: 'created', who: 'vic' }, { at: '11:00', kind: 'closed' }]);
  const kept = { version: 2, closedAt: T('11:00'), retries: { reopened: 0, handoffs: 0 },
    agents: [{ who: 'vic', provider: 'codex', available: true, commands: 9, files: [], models: {}, transcriptsWithWork: 1 }] };
  const f = receipt.receiptFile(project, 1);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(kept));
  const r = await receipt.forTask(project, { number: 1, closedAt: T('11:00') }, { now: ms('12:00') });
  assert.equal(r.agents[0].commands, 9, 'a kept version 2 receipt was thrown away (its transcripts may be gone)');
  assert.equal('prs' in r.agents[0], false, 'no prs field: the page says nothing about pull requests, not "none"');
});

test('a Codex line that parses to null is skipped, and the files after it are still read', async () => {
  const project = 'p' + (++pn);
  const pip = worker('pip');
  store.writeProfile('pip', { provider: 'openai' });
  activity(project, 1, [{ at: '10:00', kind: 'created', who: 'pip' }, { at: '11:00', kind: 'closed' }]);
  const d = path.join(SB, '.codex', 'sessions', '2026', '10', '01');
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'rollout-2026-10-01T09-00-00-aaa-null.jsonl'), 'null\n7\n');   // sorts first
  fs.writeFileSync(path.join(d, 'rollout-2026-10-01T10-00-00-pip.jsonl'), jl([
    { timestamp: T('10:00'), type: 'session_meta', payload: { cwd: fs.realpathSync(pip) } },
    { timestamp: T('10:05'), type: 'response_item', payload: { type: 'custom_tool_call', name: 'exec', call_id: 'p1', input: 'await tools.exec_command({cmd:"x"});' } },
  ]));
  const r = await receipt.forTask(project, { number: 1, closedAt: T('11:00') }, { now: ms('11:01') });
  assert.equal(r.agents[0].complete, true, 'a null line made the whole Codex scan fail');
  assert.equal(r.agents[0].commands, 1, 'the file after the bad one was not read');
});

test('a forked Codex session with no recorded fork time: everything before its first total is the replay', async () => {
  const project = 'p' + (++pn);
  const quin = worker('quin');
  store.writeProfile('quin', { provider: 'openai' });
  activity(project, 1, [{ at: '10:00', kind: 'created', who: 'quin' }, { at: '11:00', kind: 'closed' }]);
  const d = path.join(SB, '.codex', 'sessions', '2026', '10', '01');
  fs.mkdirSync(d, { recursive: true });
  const ev = (at, type, payload) => ({ ...(at ? { timestamp: T(at) } : {}), type, payload });
  const call = (at, id) => ev(at, 'response_item', { type: 'custom_tool_call', name: 'exec', call_id: id, input: 'await tools.exec_command({cmd:"x"});' });
  fs.writeFileSync(path.join(d, 'rollout-2026-10-01T10-00-00-quin.jsonl'), jl([
    ev(null, 'session_meta', { cwd: fs.realpathSync(quin), forked_from_id: 'parent' }),   // no time anywhere
    call('10:10', 'replayed-1'),
    ev('10:11', 'event_msg', { type: 'token_count', info: { total_token_usage: { input_tokens: 500, cached_input_tokens: 0, output_tokens: 50 } } }),
    call('10:40', 'own-1'),
  ]));
  const a = (await receipt.forTask(project, { number: 1, closedAt: T('11:00') }, { now: ms('11:01') })).agents[0];
  assert.equal(a.commands, 1, 'the call before the first total is the replay; the one after it is real');
});

test('files are shown by their short path under either spelling of a linked agent folder; a same-prefix sibling stays full', { skip: (() => {
  try { const t = fs.mkdtempSync(path.join(SB, 'lnk-')); fs.symlinkSync(t, t + '-l'); return false; } catch { return 'links cannot be made here'; }
})() }, async () => {
  const project = 'p' + (++pn);
  const real = fs.mkdtempSync(path.join(SB, 'realfolder-'));
  fs.symlinkSync(real, path.join(SB, 'workers', 'rue'));          // the recorded folder is a link to the real one
  store.writeProfile('rue', { provider: 'google' });
  activity(project, 1, [{ at: '10:00', kind: 'created', who: 'rue' }, { at: '11:00', kind: 'closed' }]);
  const slug = path.join(SB, '.gemini', 'tmp', 'rue-slug');
  fs.mkdirSync(path.join(slug, 'chats'), { recursive: true });
  fs.writeFileSync(path.join(slug, '.project_root'), fs.realpathSync.native(real) + '\n');   // the session records the real spelling
  const write = (id, fp) => ({ id, name: 'write_file', args: { file_path: fp }, status: 'success', timestamp: T('10:15') });
  fs.writeFileSync(path.join(slug, 'chats', 'session-1.jsonl'), jl([{ id: 'r1', type: 'gemini', timestamp: T('10:15'), model: 'gemini-3.8-flash',
    tokens: { input: 1, output: 1, cached: 0, thoughts: 0, tool: 0 },
    toolCalls: [write('w1', path.join(fs.realpathSync.native(real), 'in.md')), write('w2', fs.realpathSync.native(real) + '2/sibling.md'),
      write('w3', path.join(fs.realpathSync.native(real), '..cache', 'x'))] }]));
  const a = (await receipt.forTask(project, { number: 1, closedAt: T('11:00') }, { now: ms('11:01') })).agents[0];
  assert.deepEqual(a.files, ['in.md', fs.realpathSync.native(real) + '2/sibling.md', path.join('..cache', 'x')]);
});

/* ---- slice 3: an agent's receipts ---- */
test('an agent\'s receipts: the closed tasks it held, newest close first, its own part of each, a limit with "more"', async () => {
  const projects = require('./projects');
  const sam = worker('sam');
  worker('tia');
  const pa = 'sa' + (++pn);
  const pb = 'sb' + (++pn);
  projects.writeAll([
    { id: pa, name: 'Alpha', agents: ['sam'], tasks: [
      { number: 1, sentence: 'first', closedAt: T('11:00') },
      { number: 2, sentence: 'still open', closedAt: null },
      { number: 3, sentence: 'by parts', closedAt: null, parts: [{ id: 1, who: 'sam', closedAt: T('13:00') }] },
      { number: 4, sentence: 'tia only', closedAt: T('14:00') },
    ] },
    { id: pb, name: 'Beta', agents: ['sam'], tasks: [{ number: 1, sentence: 'on beta', closedAt: T('12:00') }] },
  ]);
  activity(pa, 1, [{ at: '10:00', kind: 'created', who: 'sam' }, { at: '11:00', kind: 'closed' }]);
  activity(pa, 2, [{ at: '10:00', kind: 'created', who: 'sam' }]);
  activity(pa, 3, [{ at: '12:30', kind: 'created', who: 'sam' }, { at: '13:00', kind: 'part-closed', partId: 1 }, { at: '13:00', kind: 'closed' }]);
  activity(pa, 4, [{ at: '13:30', kind: 'created', who: 'tia' }, { at: '14:00', kind: 'closed' }]);
  activity(pb, 1, [{ at: '11:30', kind: 'created', who: 'sam' }, { at: '12:00', kind: 'closed' }]);
  fs.writeFileSync(path.join(claudeDir(sam), 's.jsonl'), assistant('10:30', { id: 's1', usage: use(5, 5), tools: [{ id: 'st1', name: 'Bash' }] }) + '\n');
  const all = await receipt.forAgent('sam', { now: ms('15:00') });
  assert.equal(all.ok, true);
  assert.deepEqual(all.receipts.map((x) => [x.projectName, x.number]), [['Alpha', 3], ['Beta', 1], ['Alpha', 1]],
    'newest close first; the open task and the task sam never held are left out');
  assert.equal(all.receipts[2].receipt.who, 'sam');
  assert.equal(all.receipts[2].receipt.commands, 1, 'its own part of the same receipt the task page shows');
  assert.equal(all.more, false);
  const two = await receipt.forAgent('sam', { limit: 2, now: ms('15:00') });
  assert.deepEqual([two.receipts.length, two.more], [2, true]);
  assert.deepEqual((await receipt.forAgent('nobody-here', { now: ms('15:00') })).receipts, []);
});

test('an agent\'s receipts leave out a task put back (open again) and one whose close time cannot be read', async () => {
  const projects = require('./projects');
  worker('uma');
  const pc = 'sc' + (++pn);
  projects.writeAll([...projects.readAll(), { id: pc, name: 'Gamma', agents: ['uma'], tasks: [
    { number: 1, sentence: 'put back', closedAt: null },
    { number: 2, sentence: 'garbled close', closedAt: 'not a date' },
    { number: 3, sentence: 'done', closedAt: T('12:00') },
  ] }]);
  activity(pc, 1, [{ at: '10:00', kind: 'created', who: 'uma' }, { at: '11:00', kind: 'closed' }, { at: '11:30', kind: 'reopened' }]);
  activity(pc, 2, [{ at: '10:00', kind: 'created', who: 'uma' }, { at: '11:00', kind: 'closed' }]);
  activity(pc, 3, [{ at: '10:00', kind: 'created', who: 'uma' }, { at: '12:00', kind: 'closed' }]);
  const r = await receipt.forAgent('uma', { now: ms('15:00') });
  assert.deepEqual(r.receipts.map((x) => x.number), [3]);
});

test('an agent\'s receipts are worked out a few at a time, in order, and one that fails is a row, not a lost list', async (t) => {
  const projects = require('./projects');
  worker('wes');
  const pd = 'sd' + (++pn);
  const tasks = [1, 2, 3, 4, 5].map((n) => ({ number: n, sentence: 'task ' + n, closedAt: T('1' + n + ':00') }));
  projects.writeAll([...projects.readAll(), { id: pd, name: 'Delta', agents: ['wes'], tasks }]);
  for (const n of [1, 2, 3, 4, 5]) activity(pd, n, [{ at: '09:00', kind: 'created', who: 'wes' }, { at: '1' + n + ':00', kind: 'closed' }]);
  t.mock.method(console, 'error', () => {});
  let inFlight = 0;
  let most = 0;
  const receiptOf = async (pid, task) => {
    inFlight += 1; most = Math.max(most, inFlight);
    await new Promise((r) => setTimeout(r, task.number === 5 ? 15 : 2));   // the newest is slowest: order must not follow speed
    inFlight -= 1;
    if (task.number === 3) throw new Error('could not read');
    return { retries: { reopened: 0, handoffs: 0 }, agents: [{ who: 'wes', available: true, commands: task.number }] };
  };
  const r = await receipt.forAgent('wes', { now: ms('20:00'), receiptOf });
  assert.deepEqual(r.receipts.map((x) => x.number), [5, 4, 3, 2, 1], 'newest close first, whatever finished first');
  assert.deepEqual(r.receipts.map((x) => x.receipt && x.receipt.commands), [5, 4, null, 2, 1], 'the failed one is a row with no receipt');
  assert.ok(most > 1 && most <= 3, 'a few at a time, never more than three: ' + most);
});

/* #7367: while the projects file cannot be read, a task conversation keeps every row (a deleted same-numbered task's
   included), so a receipt worked out then is shown but never kept: the keep is the one write that would last. */
async function settledReceipt(name) {
  const project = 'p' + (++pn);
  const who = worker(name);
  activity(project, 1, [{ at: '10:00', kind: 'created', who: name }, { at: '12:00', kind: 'closed' }]);
  fs.writeFileSync(path.join(claudeDir(who), 's.jsonl'), assistant('10:10', { id: name + '1', usage: use(10, 1), tools: [{ id: name + 't1', name: 'Bash' }] }) + '\n');
  const pf = require('./projects').file();
  fs.mkdirSync(path.dirname(pf), { recursive: true });
  fs.writeFileSync(pf, '[]');
  return { project, task: { number: 1, closedAt: T('12:00') }, kept: receipt.receiptFile(project, 1), pf, settled: ms('12:00') + receipt.SETTLE_MS };
}

test('#7367: with the projects file damaged a settled receipt is shown but not kept; repaired, it is kept', async () => {
  const { project, task, kept, pf, settled } = await settledReceipt('fay');
  fs.writeFileSync(pf, Buffer.alloc(16, 0));
  let r;
  try { r = await receipt.forTask(project, task, { now: settled }); } finally { fs.writeFileSync(pf, '[]'); }
  assert.ok(r && Array.isArray(r.agents), 'the receipt is still worked out and shown');
  assert.equal(fs.existsSync(kept), false, 'damaged: not kept');
  await receipt.forTask(project, task, { now: settled });
  assert.equal(fs.existsSync(kept), true, 'CONTROL: repaired, the same receipt is kept');
});

test('#7367: the stamps going unknown DURING the transcript read is caught by the check before the keep', async () => {
  const { project, task, kept, pf, settled } = await settledReceipt('gus');
  const realRead = taskchat.read;
  taskchat.read = (...a) => { const rows = realRead(...a); fs.writeFileSync(pf, Buffer.alloc(16, 0)); return rows; };
  try { await receipt.forTask(project, task, { now: settled }); } finally { taskchat.read = realRead; fs.writeFileSync(pf, '[]'); }
  assert.equal(fs.existsSync(kept), false, 'damaged mid-read: not kept');
});

test('#7367: stamps unknown at entry and the file repaired DURING the read is caught by the check before it', async () => {
  const { project, task, kept, pf, settled } = await settledReceipt('ida');
  fs.writeFileSync(pf, Buffer.alloc(16, 0));
  const realRead = taskchat.read;
  taskchat.read = (...a) => { fs.writeFileSync(pf, '[]'); return realRead(...a); };
  try { await receipt.forTask(project, task, { now: settled }); } finally { taskchat.read = realRead; fs.writeFileSync(pf, '[]'); }
  assert.equal(fs.existsSync(kept), false, 'unknown at entry: not kept');
});

test('kosmos#8999: accounts sharing one projects folder through a link are read once; an account with its own folder is still read', async (t) => {
  const project = 'p' + (++pn);
  const lin = worker('lin');
  activity(project, 1, [{ at: '10:00', kind: 'created', who: 'lin' }, { at: '12:00', kind: 'closed' }]);
  const d = claudeDir(lin);
  const row = (at, o) => JSON.stringify({ type: 'assistant', timestamp: T(at), message: { model: 'claude-sonnet-5-5', role: 'assistant', usage: use(0, o), content: [] } });   // no message id: nothing else would stop a second count
  fs.writeFileSync(path.join(d, 's1.jsonl'), row('10:05', 7) + '\n');
  const shared = path.join(SB, '.claude-two');
  fs.mkdirSync(shared, { recursive: true });
  try { fs.symlinkSync(path.join(SB, '.claude', 'projects'), path.join(shared, 'projects'), 'junction'); }
  catch (e) { t.skip('this machine cannot make links: ' + e.code); return; }
  const own = path.join(SB, '.claude-three', 'projects', path.basename(d));
  fs.mkdirSync(own, { recursive: true });
  fs.writeFileSync(path.join(own, 's2.jsonl'), row('10:06', 30) + '\n');
  const was = {};
  for (const v of ['AGENT_WORKFORCE_CONFIG_ROOT', 'CLAUDE_CONFIG_DIR', 'HOME', 'USERPROFILE']) was[v] = process.env[v];
  /* The real rule, every .claude and .claude-* folder of the home, with the home inside this file's own sandbox. */
  process.env.HOME = SB;
  process.env.USERPROFILE = SB;   // what a Windows home is read from
  delete process.env.AGENT_WORKFORCE_CONFIG_ROOT;
  delete process.env.CLAUDE_CONFIG_DIR;
  try {
    const under = receipt.transcriptDirs(lin).filter((x) => fs.existsSync(x));
    assert.equal(under.length, 3, 'control: three account folders hold the agent\'s transcripts, two of them one folder: ' + under.join(', '));
    const r = await receipt.forTask(project, { number: 1, closedAt: T('12:00') }, { now: ms('12:01') });
    assert.deepEqual([r.agents[0].models['claude-sonnet-5-5'].output_tokens, r.agents[0].transcriptsRead, r.agents[0].transcriptsWithWork], [37, 2, 2]);
  } finally {
    for (const v of Object.keys(was)) if (was[v] === undefined) delete process.env[v]; else process.env[v] = was[v];
    fs.unlinkSync(path.join(shared, 'projects'));
  }
});

test('kosmos#8999: a transcript folder that lists but cannot be resolved is still read', async (t) => {
  const project = 'p' + (++pn);
  const moe = worker('moe');
  activity(project, 1, [{ at: '10:00', kind: 'created', who: 'moe' }, { at: '12:00', kind: 'closed' }]);
  fs.writeFileSync(path.join(claudeDir(moe), 's1.jsonl'), assistant('10:05', { id: 'moe1', usage: use(0, 7) }) + '\n');
  let asked = 0;
  t.mock.method(fs.promises, 'realpath', async () => { asked += 1; const e = new Error('EISDIR: illegal operation on a directory, realpath'); e.code = 'EISDIR'; throw e; });
  const r = await receipt.forTask(project, { number: 1, closedAt: T('12:00') }, { now: ms('12:01') });
  assert.ok(asked > 0, 'control: the folders are resolved through the call this replaces');
  assert.deepEqual([r.agents[0].transcriptsWithWork, r.agents[0].models['claude-sonnet-5-5'].output_tokens], [1, 7]);
});

test('kosmos#8958 B4: withCost prices each agent that was read, on a copy; an unread one and a not-ready answer are left as they were', () => {
  const b = { input_tokens: 1e6, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, rows: 1 };
  const r = { version: 3, agents: [
    { who: 'ann', available: true, models: { 'claude-fable-5': b, 'made-up-1': b } },
    { who: 'bob', available: false, because: 'provider', provider: 'grok' },
  ] };
  const was = JSON.parse(JSON.stringify(r));
  const out = receipt.withCost(r);
  assert.deepEqual(out.agents[0].cost, { usd: 10, unpriced: ['made-up-1'] });
  assert.ok(!('cost' in out.agents[1]), 'an agent whose work was not read has no cost, never a zero');
  assert.deepEqual(r, was, 'the receipt it was given (kept, or shared by two requests) is not written on');
  const notReady = { ready: false, because: 'open' };
  assert.deepEqual(receipt.withCost(notReady), notReady);
  assert.equal(receipt.withCost(null), null);
});
