'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#8710 slice 3: engine/handoversend.js, the leaving member's computer packing a hand-over. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const hs = require('./handoversend');
const { hpkeKeyPair } = require('./hpke');
const sealPub = () => hpkeKeyPair().pk.toString('base64');
// kosmos#8733: escrowd's history key (a test stand-in), the successor's computer, and the fields /mine carries for it.
const seal = require('./handoverseal');
const dkh = require('./devkeyhist');
const ESCROWD = crypto.generateKeyPairSync('ed25519');
dkh.setVerifyingKeyForTests(ESCROWD.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32));
const SUCC = crypto.generateKeyPairSync('ed25519');
function signedHistory(org, member, publicKey, t, extra) {
  const entries = [Object.assign({ kind: 'enrol', key: seal.keyHex(publicKey), at: 0, backfill: false }, extra || {})];
  return { org, member, entries, issuedAt: t, signature: crypto.sign(null, dkh.encodeHead(org, member, entries, t), ESCROWD.privateKey).toString('base64url') };
}
// kosmos#8764: this (leaving) computer's device key, listed in escrowd's history for its member m-leave.
const LEAVER = crypto.generateKeyPairSync('ed25519');
/* escrowd's signed hand-over record for a part, issued at t: an admin approved m-leave -> m-succ for these agents. */
function signedRecord(p, t, over) {
  const r = Object.assign({ org: 'org1', id: p.id, from: 'm-leave', to: 'm-succ', agents: p.agents, issuedAt: t }, over || {});
  return Object.assign(r, { signature: crypto.sign(null, seal.encodeRecord(r), ESCROWD.privateKey).toString('base64url') });
}
/* A send part's seal fields for its seal_pub, issued at t (Unix s; the test's clock): what the coordinator relays. */
const tie = (p, t = Math.floor(Date.now() / 1000)) => Object.assign({
  seal_sig: seal.signSeal(p.id, p.seal_pub, SUCC.privateKey), seal_signer: seal.keyHex(SUCC.publicKey), seal_member: 'm-succ',
  seal_history: signedHistory('org1', 'm-succ', SUCC.publicKey, t),
  record: signedRecord(p, t), own_member: 'm-leave', own_history: signedHistory('org1', 'm-leave', LEAVER.publicKey, t),
}, p);
const up = require('./backupupload');

const rows = [
  { name: 'permit-intake', shownAs: 'Permit Intake', profile: true, removed: false },
  { name: 'ledger', shownAs: 'Ledger', profile: true, removed: false },
  { name: 'old', shownAs: 'Old', profile: true, removed: true },
  { name: 'stray', shownAs: 'Stray', profile: false, removed: false },
  { name: 'twin-a', shownAs: 'Twin', profile: true, removed: false },
  { name: 'twin-b', shownAs: 'Twin', profile: true, removed: false },
];

test('names resolve by machine name or shown name, and a missing or doubled one fails with that name', () => {
  assert.deepEqual(hs.resolveNames(['Permit Intake', 'ledger'], rows), { ok: true, names: [{ name: 'permit-intake', label: 'Permit Intake' }, { name: 'ledger', label: 'ledger' }] });
  assert.deepEqual(hs.resolveNames(['Ledger', 'ledger'], rows), { ok: true, names: [{ name: 'ledger', label: 'Ledger' }] });
  assert.equal(hs.resolveNames(['Old'], rows).final, undefined, 'a missing name may be mid-rename: an ordinary try');
  assert.equal(hs.resolveNames(['Twin'], rows).final, true, 'an ambiguous one is decided');
  assert.match(hs.resolveNames(['Old'], rows).because, /no agent called Old/);       // removed
  assert.match(hs.resolveNames(['Stray'], rows).because, /no agent called Stray/);   // no profile
  assert.match(hs.resolveNames(['Twin'], rows).because, /more than one agent on this computer is called Twin/);
  assert.equal(hs.resolveNames([], rows).ok, false);
  assert.equal(hs.resolveNames(['x', 3], rows).ok, false);
});

test('kosmos#8738: counting a folder gives the event loop a turn every few entries, and still counts every byte', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-walk-'));
  try {
    let bytes = 0;
    for (let i = 0; i < 6; i++) {
      const d = path.join(base, 'd' + i);
      fs.mkdirSync(d);
      for (let j = 0; j < 5; j++) { fs.writeFileSync(path.join(d, 'f' + j), 'x'.repeat(i + j)); bytes += i + j; }
    }
    fs.symlinkSync(path.join(base, 'd0'), path.join(base, 'link'));   // a link is counted as an entry, never followed
    // 37 entries (6 folders, 30 files, 1 link): with a turn every 10, other work runs at least 3 times meanwhile.
    let turns = 0, on = true;
    const spin = () => { if (on) { turns++; setImmediate(spin); } };
    setImmediate(spin);
    const got = await hs.folderBytes(base, 10);
    on = false;
    assert.equal(got, bytes);
    assert.ok(turns >= 3, `the walk gave the loop ${turns} turns`);
    // The default step is used for a missing or bad one; the count is the same.
    assert.equal(await hs.folderBytes(base), bytes);
    assert.equal(await hs.folderBytes(base, 0), bytes);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('session files are trimmed newest first to the byte cap, across roots', () => {
  const st = { 'a/1': [10, 100], 'a/2': [10, 300], 'b/1': [15, 200], 'b/2': [5, 50] };
  const stat = (p) => { const k = p.split(path.sep).slice(-2).join('/'); const v = st[k]; if (!v) throw new Error('nope'); return { isFile: () => true, size: v[0], mtimeMs: v[1] }; };
  const roots = [{ name: 'sessions/x/claude', path: '/r/a', only: ['1', '2', 'gone'] }, { name: 'sessions/x/codex', path: '/r/b', only: ['1', '2'] }];
  // cap 30: a/2 (300) 10, b/1 (200) 15 -> 25; a/1 (10) would make 35: skipped; b/2 (5) fits -> 30.
  assert.deepEqual(hs.trimSessions(roots, 30, { stat }), [
    { name: 'sessions/x/claude', path: '/r/a', only: ['2'] },
    { name: 'sessions/x/codex', path: '/r/b', only: ['1', '2'] },
  ]);
  // The newest file is kept even alone over the cap; nothing else then fits.
  assert.deepEqual(hs.trimSessions(roots, 4, { stat }), [{ name: 'sessions/x/claude', path: '/r/a', only: ['2'] }]);
  assert.deepEqual(hs.trimSessions([{ name: 'sessions/x/claude', path: '/r/a', only: ['gone'] }], 4, { stat }), []);
});

test('kosmos#8738: a Claude session is kept or dropped whole, its transcript with the files under its folder', () => {
  // s1: an old small transcript with a big, new subagent file; s2: a newer transcript alone. Codex date folders are not
  // sessions: each rollout stands alone.
  const st = {
    'a/s1.jsonl': [5, 100], 'a/s1/subagents/agent-1.jsonl': [40, 900], 'a/s2.jsonl': [20, 500],
    'a/memory/notes.md': [3, 1], 'a/stray/x.json': [2, 50],
    'b/2026/12/01/rollout-1.jsonl': [10, 400], 'b/2026/12/02/rollout-2.jsonl': [10, 600],
  };
  const stat = (p) => { const rel = path.relative('/r', p).split(path.sep).join('/'); const v = st[rel]; if (!v) throw new Error('nope'); return { isFile: () => true, size: v[0], mtimeMs: v[1] }; };
  const claude = { name: 'sessions/x/claude', path: '/r/a', only: ['memory/notes.md', 's1.jsonl', 's1/subagents/agent-1.jsonl', 's2.jsonl', 'stray/x.json'] };
  const codex = { name: 'sessions/x/codex', path: '/r/b', only: ['2026/12/01/rollout-1.jsonl', '2026/12/02/rollout-2.jsonl'] };
  // Cap 30: memory (3), then s1 by its newest file (900): 45 more would make 48, over, so its transcript alone (5) is
  // kept, 8; rollout-2 (600) 18; s2 (500, 20) 38: over; rollout-1 (400) 28; stray (50) 30.
  assert.deepEqual(hs.trimSessions([claude, codex], 30, { stat }), [
    { name: 'sessions/x/claude', path: '/r/a', only: ['memory/notes.md', 's1.jsonl', 'stray/x.json'] },
    { name: 'sessions/x/codex', path: '/r/b', only: ['2026/12/01/rollout-1.jsonl', '2026/12/02/rollout-2.jsonl'] },
  ]);
  // Room for s1: its transcript and subagent file come together, ahead of the newer-by-transcript s2.
  assert.deepEqual(hs.trimSessions([claude], 50, { stat })[0].only, ['memory/notes.md', 's1.jsonl', 's1/subagents/agent-1.jsonl', 'stray/x.json']);
  // A session folder whose transcript is not listed is not a session: its files stand alone, and the too-big newest
  // one is skipped for the one that fits.
  const orphan = { name: 'sessions/x/claude', path: '/r/a', only: ['s1/subagents/agent-1.jsonl', 's2.jsonl'] };
  assert.deepEqual(hs.trimSessions([orphan], 25, { stat })[0].only, ['s2.jsonl'], 'the over-cap newest file skipped for one that fits');
  // A listed transcript that is gone anchors nothing: the folder's files stand alone, never a fragment kept as a session.
  // (review 2: s1.jsonl IS listed and stat fails for it.) Alone, agent-1 (10) and s2 (10) fit at 25 and the old tool
  // result (30) does not; anchored as one s1 session, its 40 would be skipped whole and only s2 kept.
  const gone = { name: 'sessions/x/claude', path: '/r/a', only: ['s1.jsonl', 's1/subagents/agent-1.jsonl', 's1/tool-results/t.txt', 's2.jsonl'] };
  const st9 = Object.assign({}, st, { 'a/s1/subagents/agent-1.jsonl': [10, 900], 'a/s1/tool-results/t.txt': [30, 50], 'a/s2.jsonl': [10, 500] });
  delete st9['a/s1.jsonl'];
  const stat9 = (p) => { const rel = path.relative('/r', p).split(path.sep).join('/'); const v = st9[rel]; if (!v) throw new Error('nope'); return { isFile: () => true, size: v[0], mtimeMs: v[1] }; };
  assert.deepEqual(hs.trimSessions([gone], 25, { stat: stat9 })[0].only, ['s1/subagents/agent-1.jsonl', 's2.jsonl']);
  // review 1 and 3: a session over the room left is never kept whole over the cap; its transcript alone (5) is, then s2
  // (20) makes 25.
  assert.deepEqual(hs.trimSessions([{ name: 'sessions/x/claude', path: '/r/a', only: ['s1.jsonl', 's1/subagents/agent-1.jsonl', 's2.jsonl'] }], 25, { stat })[0].only,
    ['s1.jsonl', 's2.jsonl']);
  // Never a subagent file without its transcript: file by file (main before #8738), the new 5-byte subagent file and u
  // would be kept and the 30-byte transcript dropped. Here t (35) and its transcript (30) are both over 20: t is skipped.
  const stf = { 'f/t.jsonl': [30, 100], 'f/t/subagents/a.jsonl': [5, 900], 'f/u.jsonl': [10, 500] };
  const statf = (p) => { const rel = path.relative('/r', p).split(path.sep).join('/'); const v = stf[rel]; if (!v) throw new Error('nope'); return { isFile: () => true, size: v[0], mtimeMs: v[1] }; };
  assert.deepEqual(hs.trimSessions([{ name: 'sessions/x/claude', path: '/r/f', only: ['t.jsonl', 't/subagents/a.jsonl', 'u.jsonl'] }], 20, { stat: statf })[0].only, ['u.jsonl']);
  // A memory note over the whole cap is skipped when anything else fits, and kept alone when nothing does.
  const stm = { 'm/memory/big.md': [50, 1], 'm/x.jsonl': [10, 500] };
  const statm = (p) => { const rel = path.relative('/r', p).split(path.sep).join('/'); const v = stm[rel]; if (!v) throw new Error('nope'); return { isFile: () => true, size: v[0], mtimeMs: v[1] }; };
  assert.deepEqual(hs.trimSessions([{ name: 'sessions/x/claude', path: '/r/m', only: ['memory/big.md', 'x.jsonl'] }], 20, { stat: statm })[0].only, ['x.jsonl']);
  assert.deepEqual(hs.trimSessions([{ name: 'sessions/x/claude', path: '/r/m', only: ['memory/big.md'] }], 20, { stat: statm })[0].only, ['memory/big.md']);
  // Nothing fits: ONE file, as before the grouping: the newest session's own transcript, not its subagent file.
  assert.deepEqual(hs.trimSessions([{ name: 'sessions/x/claude', path: '/r/a', only: ['s1.jsonl', 's1/subagents/agent-1.jsonl'] }], 4, { stat })[0].only,
    ['s1.jsonl']);
  // review 2 and 4: Codex date folders are not grouped, at a cap where grouping would differ and the nothing-fits
  // fallback cannot hide it (the Claude root keeps something first). Cap 20: memory 3, s1's transcript 8, rollout-2
  // (600) 18, s2 over, rollout-1 over, stray 20. Grouped by year, the rollouts (20, at 600) would be over at 28: none.
  assert.deepEqual(hs.trimSessions([claude, codex], 20, { stat }), [
    { name: 'sessions/x/claude', path: '/r/a', only: ['memory/notes.md', 's1.jsonl', 'stray/x.json'] },
    { name: 'sessions/x/codex', path: '/r/b', only: ['2026/12/02/rollout-2.jsonl'] },
  ]);
  // A Grok session (<folder>/<id>/ with its four record files) is kept or dropped whole, like a Claude one.
  const stk = { 'k/w/s1/chat_history.jsonl': [5, 100], 'k/w/s1/summary.json': [1, 950], 'k/w/s1/events.jsonl': [20, 120], 'k/w/s2/chat_history.jsonl': [8, 500] };
  const statk = (p) => { const rel = path.relative('/r', p).split(path.sep).join('/'); const v = stk[rel]; if (!v) throw new Error('nope'); return { isFile: () => true, size: v[0], mtimeMs: v[1] }; };
  const grok = { name: 'sessions/x/grok', path: '/r/k', only: ['w/s1/chat_history.jsonl', 'w/s1/events.jsonl', 'w/s1/summary.json', 'w/s2/chat_history.jsonl'] };
  // s1 (26 together) is over 20: its chat_history alone (5) is kept, never its newest 1-byte summary alone; s2 (8) 13.
  assert.deepEqual(hs.trimSessions([grok], 20, { stat: statk })[0].only, ['w/s1/chat_history.jsonl', 'w/s2/chat_history.jsonl']);
  assert.deepEqual(hs.trimSessions([grok], 40, { stat: statk })[0].only, grok.only);
  // review 4: a Grok folder whose chat_history is not readable is no session: its files stand alone, the newest first.
  // Cap 25: alone, summary (950) 1, s2 (500) 9, events (120) 29 over; grouped, s1's 21 then s2 29 over would differ.
  const nochat = { name: 'sessions/x/grok', path: '/r/k', only: ['w/s1/chat_history.jsonl', 'w/s1/events.jsonl', 'w/s1/summary.json', 'w/s2/chat_history.jsonl'] };
  const stk2 = Object.assign({}, stk); delete stk2['k/w/s1/chat_history.jsonl'];
  const statk2 = (p) => { const rel = path.relative('/r', p).split(path.sep).join('/'); const v = stk2[rel]; if (!v) throw new Error('nope'); return { isFile: () => true, size: v[0], mtimeMs: v[1] }; };
  assert.deepEqual(hs.trimSessions([nochat], 25, { stat: statk2 })[0].only, ['w/s1/summary.json', 'w/s2/chat_history.jsonl']);
  // The same layout in a root that is not Grok's stands file by file.
  assert.deepEqual(hs.trimSessions([Object.assign({}, grok, { name: 'sessions/x/codex' })], 20, { stat: statk })[0].only, ['w/s1/chat_history.jsonl', 'w/s1/summary.json', 'w/s2/chat_history.jsonl']);
  // Gemini keeps session-*.jsonl at the top with no session folders: each is its own one-file unit (a smoke check;
  // there is nothing to group at depth 0).
  const stg = { 'g/session-1.jsonl': [10, 100], 'g/session-2.jsonl': [10, 200] };
  const statg = (p) => { const rel = path.relative('/r', p).split(path.sep).join('/'); const v = stg[rel]; if (!v) throw new Error('nope'); return { isFile: () => true, size: v[0], mtimeMs: v[1] }; };
  assert.deepEqual(hs.trimSessions([{ name: 'sessions/x/gemini', path: '/r/g', only: ['session-1.jsonl', 'session-2.jsonl'] }], 15, { stat: statg })[0].only,
    ['session-2.jsonl']);
});

test('only a send part in packing with a key is packed', () => {
  const k = sealPub();
  const got = hs.sendable({ handovers: [
    { id: 'h1', side: 'send', state: 'packing', seal_pub: k, agents: ['a'] },
    { id: 'h2', side: 'receive', state: 'packing', seal_pub: k },
    { id: 'h3', side: 'send', state: 'requested', seal_pub: null },
    { id: 'h4', side: 'send', state: 'packed', seal_pub: k },
    { id: '../x', side: 'send', state: 'packing', seal_pub: k },
  ] });
  assert.deepEqual(got.map((h) => h.id), ['h1']);
  assert.deepEqual(hs.sendable(null), []);
});

function world() {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'khandsend-')));
  const workers = path.join(base, 'workers'), profiles = path.join(base, 'data', 'profiles'), sess = path.join(base, 'sess');
  for (const d of [path.join(workers, 'ledger', 'Files'), profiles, sess]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(workers, 'ledger', 'CLAUDE.md'), 'you keep the ledger\n');
  fs.writeFileSync(path.join(workers, 'ledger', 'Files', 'q3.txt'), 'quarter three\n');
  fs.writeFileSync(path.join(profiles, 'ledger.json'), JSON.stringify({ name: 'ledger' }));
  fs.writeFileSync(path.join(sess, 'one.jsonl'), '{"m":1}\n');
  return { base, workers, profiles, sess };
}
const depsFor = (w, extra) => Object.assign({
  root: path.join(w.base, 'data'),   // send-<id>.json goes here, never into this computer's real data folder
  survey: () => ({ ok: true, agents: rows }),
  inputsHere: () => ({ protect: [path.join(w.base, 'data')], protectIncomplete: false,
    sessions: (dir, seg) => [{ name: `sessions/${seg}/claude`, path: w.sess, optional: true, only: ['one.jsonl'] }] }),
  workerDir: (n) => path.join(w.workers, n),
  profilesDir: w.profiles,
  deviceKey: () => ({ ok: true, privateKey: LEAVER.privateKey }),
}, extra || {});
const part = (extra, t) => tie(Object.assign({ id: 'ho1', side: 'send', state: 'packing', seal_pub: sealPub(), agents: ['Ledger'] }, extra || {}), t);

test('a pack input carries the folder and the sessions, never the profile, under the hand-over context', async () => {
  const w = world();
  try {
    const p = await hs.packInput(part(), 'org1', depsFor(w));
    assert.equal(p.ok, true, p.because);
    assert.deepEqual(p.input.roots.map((r) => r.name), ['workers/ledger', 'sessions/ledger/claude']);
    assert.equal(p.input.roots.some((r) => r.path === w.profiles || /^profiles\//.test(r.name)), false, 'no profile: it holds the install id');
    assert.deepEqual(p.input.handover, { id: 'ho1', prefix: 'handover/org1/ho1/' });
    assert.equal(p.input.ctx.epoch, 'handover');
    assert.equal(p.input.memberPk.length, 32);
    // A new naming key every pack.
    assert.notDeepEqual((await hs.packInput(part(), 'org1', depsFor(w))).input.namingKey, p.input.namingKey);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a pack input is refused for a bad key, a protected folder, a missing folder or a missing device key', async () => {
  const w = world();
  try {
    assert.match((await hs.packInput(part({ seal_pub: crypto.randomBytes(31).toString('base64') }), 'org1', depsFor(w))).because, /key for this hand-over/);
    assert.match((await hs.packInput(part({ seal_pub: 'not base64!' }), 'org1', depsFor(w))).because, /key for this hand-over/);
    // 32 bytes, but bit 255 set: not a canonical X25519 key (half of all random 32-byte strings).
    const high = hpkeKeyPair().pk; high[31] |= 0x80;
    assert.match((await hs.packInput(part({ seal_pub: high.toString('base64') }), 'org1', depsFor(w))).because, /key for this hand-over/);
    // The agent folder inside Kosmos's own data.
    fs.mkdirSync(path.join(w.base, 'data', 'ledger'));
    assert.match((await hs.packInput(part(), 'org1', depsFor(w, { workerDir: (n) => path.join(w.base, 'data', n) }))).because, /holds, or is inside/);
    // The agent folder holding Kosmos's data.
    assert.match((await hs.packInput(part(), 'org1', depsFor(w, { workerDir: () => w.base }))).because, /holds, or is inside/);
    assert.match((await hs.packInput(part(), 'org1', depsFor(w, { workerDir: (n) => path.join(w.base, 'nowhere', n) }))).because, /folder of Ledger could not be found/);   // the company's name for it
    const nd = await hs.packInput(part(), 'org1', depsFor(w, { deviceKey: () => ({ ok: false, because: 'no key here' }) }));
    assert.equal(nd.because, 'no key here');
    assert.equal((await hs.packInput(part(), 'org1', depsFor(w, { inputsHere: () => ({ protect: [], protectIncomplete: true }) }))).ok, false);
    assert.equal((await hs.packInput(part(), 'org1', depsFor(w, { survey: () => ({ ok: false }) }))).retryLater, true);
    // The control: the same world packs.
    assert.equal((await hs.packInput(part(), 'org1', depsFor(w))).ok, true);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('the real snapshot accepts the pack input and asks the hand-over grant first', async () => {
  const w = world();
  try {
    const p = await hs.packInput(part(), 'org1', depsFor(w));
    const calls = [];
    const r = await require('./backupsnapshot').takeSnapshot(p.input, { macRequest: async (m, route) => { calls.push(route); return { ok: false, because: 'stopped by the test' }; }, sleep: async () => {} });
    assert.equal(r.ok, false);
    assert.deepEqual([...new Set(calls)], [up.HANDOVER_GRANT_ROUTE], r.because);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a tick packs one part; a final failure is kept, another waits RETRY_MS, retryLater waits SOFT_RETRY_MS', async () => {
  const w = world();
  try {
    const parts = [part({ id: 'ho1' }, 0), part({ id: 'ho2' }, 0)];
    const asked = [];
    const takes = [];
    let clock = 1000;
    let answer = { ok: false, final: true, because: 'refused for good' };
    const d = depsFor(w, {
      org: () => 'org1',
      now: () => clock,
      macRequest: async (m, route, body) => { asked.push(route); assert.deepEqual(body, {}); return { ok: true, data: { handovers: parts } }; },
      takeSnapshot: async (input) => { takes.push(input.handover.id); return answer; },
    });
    const state = hs.newSendState();
    assert.deepEqual(await hs.tick(state, d), { ok: false, id: 'ho1', because: 'refused for good' });
    assert.equal(asked[0], hs.MINE_ROUTE);
    // ho1 is decided: the next tick moves to ho2. A coordinator error (no final, no retryLater) waits RETRY_MS.
    answer = { ok: false, because: 'HTTP 503' };
    assert.equal((await hs.tick(state, d)).id, 'ho2');
    assert.deepEqual(await hs.tick(state, d), { ok: true, none: true }, 'tried again before RETRY_MS');
    clock += hs.RETRY_MS + 1;
    answer = { ok: false, retryLater: true, because: 'later' };
    assert.equal((await hs.tick(state, d)).id, 'ho2');
    assert.deepEqual(await hs.tick(state, d), { ok: true, none: true }, 'retryLater waits SOFT_RETRY_MS');
    clock += hs.SOFT_RETRY_MS + 1;
    assert.equal((await hs.tick(state, d)).id, 'ho2', 'then tries again');
    clock += hs.SOFT_RETRY_MS + 1;
    answer = { ok: true };
    assert.equal((await hs.tick(state, d)).ok, true);
    assert.deepEqual(await hs.tick(state, d), { ok: true, none: true });
    assert.deepEqual(takes, ['ho1', 'ho2', 'ho2', 'ho2', 'ho2']);
    // A changed part (a new key) is tried again.
    parts[0] = part({ id: 'ho1' }, 0);
    assert.equal((await hs.tick(state, d)).id, 'ho1');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

/* kosmos#8738: /mine answers these parts; HAVE_ROUTE signs one HEAD link per key (a local URL, as a test's store). */
const haveOr = (rows, seen) => async (m, route, body) => {
  if (route === hs.HAVE_ROUTE) { if (seen) seen.push(body.keys); return { ok: true, data: { heads: body.keys.map((key) => ({ key, url: `https://store.test/${key}`, headers: {} })) } }; }
  return { ok: true, data: { handovers: rows } };
};
/* A HEAD answer per key: gone (404), else 200 with length 100 (or what `len` says). */
const heads = (gone, len) => async (url, o) => {
  assert.equal(o.method, 'HEAD');
  assert.equal(o.headers.range, undefined, 'never a range request');
  const key = new URL(url).pathname.slice(1);
  if (gone.has(key)) return { status: 404, headers: new Headers() };
  const n = len ? len(key) : 100;
  return { status: 200, headers: new Headers(n === null ? {} : { 'content-length': String(n) }) };
};

test('kosmos#8738: a failed try leaves an index (owner-only) that the next try of the same part uses with the same naming key', async () => {
  const w = world();
  try {
    const one = part({ id: 'hidx' }, 0);
    let clock = 1000;
    const inputs = [];
    const snap = require('./backupsnapshot');
    const entry = (n, mk) => [n.repeat(64), { key: `handover/org1/hidx/o${n}`, lockedUntilMs: null, memberKeyId: mk, size: 100 }];
    let answer = null;
    const d = depsFor(w, { org: () => 'org1', now: () => clock, macRequest: haveOr([one]), fetch: heads(new Set()),
      takeSnapshot: async (input) => { inputs.push(input); return answer(input); } });
    const file = path.join(d.root, 'handover', 'send-hidx.index.json');
    const st = hs.newSendState();
    // Try 1 stores two chunks, then fails (counted, not final).
    answer = (i) => ({ ok: false, because: 'HTTP 503', bucket: 'b1', added: new Map([entry('a', snap.memberKeyIdOf(i.memberPk)), entry('b', snap.memberKeyIdOf(i.memberPk))]) });
    await hs.tick(st, d);
    assert.equal(inputs[0].index, undefined, 'a first try has no index');
    if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepEqual([saved.org, saved.bucket, saved.entries.length], ['org1', 'b1', 2]);
    // Try 2: the same naming key, the index and its bucket; it stores one more, which joins the index.
    clock += hs.RETRY_MS + 1;
    answer = (i) => ({ ok: false, because: 'HTTP 503', bucket: 'b1', added: new Map([entry('c', snap.memberKeyIdOf(i.memberPk))]) });
    await hs.tick(st, d);
    assert.ok(inputs[1].namingKey.equals(inputs[0].namingKey), 'the same naming key');
    assert.equal(inputs[1].bucket, 'b1');
    assert.deepEqual([...inputs[1].index.keys()].sort(), ['a'.repeat(64), 'b'.repeat(64)]);
    assert.equal([...inputs[1].index.values()][0].memberKeyId, snap.memberKeyIdOf(inputs[1].memberPk));
    clock += hs.RETRY_MS + 1;
    answer = () => ({ ok: false, staleIndex: true, because: 'the index holds an entry this snapshot cannot name' });
    await hs.tick(st, d);
    assert.equal(inputs[2].index.size, 3, 'merged across tries');
    assert.equal(fs.existsSync(file), false, 'a stale index is dropped');
    // Try 4 starts whole: no index, a new naming key.
    clock += hs.RETRY_MS + 1;
    answer = (i) => ({ ok: false, because: 'HTTP 503', bucket: 'b1', added: new Map([entry('d', snap.memberKeyIdOf(i.memberPk))]) });
    await hs.tick(st, d);
    assert.equal(inputs[3].index, undefined);
    assert.ok(!inputs[3].namingKey.equals(inputs[0].namingKey));
    // An index for another part (a new key) or another company is never used.
    const other = Object.assign(JSON.parse(fs.readFileSync(file, 'utf8')), { org: 'org2' });
    fs.writeFileSync(file, JSON.stringify(other));
    clock += hs.RETRY_MS + 1;
    answer = () => ({ ok: true });
    await hs.tick(st, d);
    assert.equal(inputs[4].index, undefined, 'another company\'s index');
    assert.equal(fs.existsSync(file), false, 'a pack that finished leaves no index');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('kosmos#8738: before a try uses its index, every reused object is HEADed: gone (404 or 403) is uploaded again, anything unclear packs whole', async () => {
  const snap = require('./backupsnapshot');
  // Each case: what the store answers for object `b`, and what try 2 is given.
  const cases = [
    ['b is gone (404): only a stays in the index', { gone: ['b'] }, (i) => assert.deepEqual([...i.index.keys()], ['a'.repeat(64)])],
    ['both present: both stay', {}, (i) => assert.equal(i.index.size, 2)],
    ['all gone: no index, the same naming key', { gone: ['a', 'b'] }, (i, i0) => { assert.equal(i.index, undefined); assert.ok(i.namingKey.equals(i0.namingKey)); }],
    ['b has another length: no index at all, and the index is wrong', { len: (k) => (k.endsWith('ob') ? 99 : 100) }, (i) => assert.equal(i.index, undefined), 'dropped'],
    ['b answers 200 with no length (a proxy dropped it): only a is reused, and the file stays', { len: (k) => (k.endsWith('ob') ? null : 100) }, (i) => assert.deepEqual([...i.index.keys()], ['a'.repeat(64)]), 'kept'],
    ['b answers 403 (a store key that may not list its bucket says 403 for missing): b is gone, only a stays', { forbid: ['b'] }, (i) => assert.deepEqual([...i.index.keys()], ['a'.repeat(64)]), 'kept'],
    ['both answer 403: both gone, no index, the same naming key', { forbid: ['a', 'b'] }, (i, i0) => { assert.equal(i.index, undefined); assert.ok(i.namingKey.equals(i0.namingKey)); }],
    ['a gone (404) and b 403: both gone, the same naming key', { gone: ['a'], forbid: ['b'] }, (i, i0) => { assert.equal(i.index, undefined); assert.ok(i.namingKey.equals(i0.namingKey)); }],
    ['b answers 500: unclear, only a, which was confirmed, is reused, and b stays in the file', { fail: ['b'] }, (i) => assert.deepEqual([...i.index.keys()], ['a'.repeat(64)]), 'kept'],
    ['a gone (404) and b 500: nothing confirmed, the file loses a and keeps b', { gone: ['a'], fail: ['b'] }, (i) => assert.equal(i.index, undefined), 'kept'],
    ['no HAVE route (an older Kosmos+): no index this try', { noRoute: true }, (i) => assert.equal(i.index, undefined), 'kept'],
    ['plain http links: never fetched, no index this try', { http: true }, (i) => assert.equal(i.index, undefined), 'kept'],
    ['links carrying credentials: never fetched, no index this try', { creds: true }, (i) => assert.equal(i.index, undefined), 'kept'],
  ];
  for (const [why, store, check, dropped] of cases) {
    const w = world();
    try {
      const one = part({ id: 'hhead' }, 0);
      let clock = 1000;
      const inputs = [];
      const asked = [];
      const gone = new Set((store.gone || []).map((n) => `handover/org1/hhead/o${n}`));
      const fetchFn = async (url, o) => {
        fetched++;
        const key = new URL(url).pathname.slice(1);
        if ((store.forbid || []).some((n) => key.endsWith('o' + n))) return { status: 403, headers: new Headers() };
        if ((store.fail || []).some((n) => key.endsWith('o' + n))) return { status: 500, headers: new Headers() };
        return heads(gone, store.len)(url, o);
      };
      const mac = async (m, route, body) => {
        if (route === hs.HAVE_ROUTE && store.noRoute) return { ok: false, because: 'refused (HTTP 404 on ' + route + ')' };
        const r = await haveOr([one], asked)(m, route, body);
        if (route === hs.HAVE_ROUTE && store.http) r.data.heads = r.data.heads.map((h) => Object.assign(h, { url: h.url.replace('https:', 'http:') }));
        if (route === hs.HAVE_ROUTE && store.creds) r.data.heads = r.data.heads.map((h) => Object.assign(h, { url: h.url.replace('https://', 'https://u:p@') }));
        return r;
      };
      let fetched = 0;
      const d = depsFor(w, { org: () => 'org1', now: () => clock, macRequest: mac, fetch: fetchFn,
        takeSnapshot: async (input) => { inputs.push(input); return inputs.length === 1
          ? { ok: false, because: 'HTTP 503', bucket: 'b1', added: new Map(['a', 'b'].map((n) => [n.repeat(64), { key: `handover/org1/hhead/o${n}`, lockedUntilMs: null, memberKeyId: snap.memberKeyIdOf(input.memberPk), size: 100 }])) }
          : { ok: false, because: 'HTTP 503' }; } });
      const st = hs.newSendState();
      await hs.tick(st, d);
      clock += hs.RETRY_MS + 1;
      await hs.tick(st, d);
      assert.deepEqual(asked.flat().sort(), store.noRoute ? [] : ['handover/org1/hhead/oa', 'handover/org1/hhead/ob'], why);
      check(inputs[1], inputs[0]);
      if (store.http || store.creds) assert.equal(fetched, 0, why);
      // A try that stores nothing (as here) leaves an index whose check may pass later; one shown wrong is removed.
      if (dropped) assert.equal(fs.existsSync(path.join(d.root, 'handover', 'send-hhead.index.json')), dropped === 'kept', why);
      // The file keeps every entry but those seen gone (a 404 or a 403), including any not yet confirmed.
      if (why.startsWith('b answers 500')) {
        const j = JSON.parse(fs.readFileSync(path.join(d.root, 'handover', 'send-hhead.index.json'), 'utf8'));
        assert.deepEqual([j.bucket, j.entries.map((x) => x[1])], ['b1', ['handover/org1/hhead/oa', 'handover/org1/hhead/ob']], why + ': b, unconfirmed, stays');
      }
      if (why.startsWith('a gone (404) and b 500')) {
        const j = JSON.parse(fs.readFileSync(path.join(d.root, 'handover', 'send-hhead.index.json'), 'utf8'));
        assert.deepEqual([j.bucket, j.entries.map((x) => x[1])], ['b1', ['handover/org1/hhead/ob']], why);
      }
      if (why.startsWith('both answer 403') || why.startsWith('a gone (404) and b 403')) assert.equal(fs.existsSync(path.join(d.root, 'handover', 'send-hhead.index.json')), false, why + ': nothing left to name');
      if (why.startsWith('all gone')) assert.equal(fs.existsSync(path.join(d.root, 'handover', 'send-hhead.index.json')), false, why + ': nothing left to name');
      if (why.startsWith('b is gone')) assert.equal(JSON.parse(fs.readFileSync(path.join(d.root, 'handover', 'send-hhead.index.json'), 'utf8')).entries.length, 1, why + ': b leaves the file');
      if (why.startsWith('b answers 403')) assert.equal(JSON.parse(fs.readFileSync(path.join(d.root, 'handover', 'send-hhead.index.json'), 'utf8')).entries.length, 1, why + ': b leaves the file');
    } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
  }
});

test('kosmos#8738: a big index is asked in batches of 100, at most 8 HEADs at once, and every confirmed chunk is reused', async () => {
  const snap = require('./backupsnapshot');
  const w = world();
  try {
    const one = part({ id: 'hbig' }, 0);
    let clock = 1000;
    const inputs = [];
    const asked = [];
    let answer = null;
    let now = 0, most = 0;
    const counting = async (url, o) => {
      now++; most = Math.max(most, now);
      await new Promise((r) => setImmediate(r));
      now--;
      return heads(new Set())(url, o);
    };
    const d = depsFor(w, { org: () => 'org1', now: () => clock, macRequest: haveOr([one], asked), fetch: counting,
      takeSnapshot: async (input) => { inputs.push(input); return answer(input); } });
    const st = hs.newSendState();
    answer = (i) => ({ ok: false, because: 'HTTP 503', bucket: 'b1',
      added: new Map(Array.from({ length: 150 }, (_, n) => [n.toString(16).padStart(64, '0'), { key: `handover/org1/hbig/o${n}`, lockedUntilMs: null, memberKeyId: snap.memberKeyIdOf(i.memberPk), size: 100 }])) });
    await hs.tick(st, d);
    clock += hs.RETRY_MS + 1;
    answer = () => ({ ok: false, because: 'HTTP 503' });
    await hs.tick(st, d);
    assert.deepEqual(asked.map((k) => k.length), [100, 50], 'two coordinator calls');
    assert.equal(inputs[1].index.size, 150, 'every chunk confirmed and reused');
    assert.ok(most > 1 && most <= 8, `HEADs at once: ${most}`);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('kosmos#8738: the HEAD check stops at its time limit and reuses only what it confirmed, keeping the index; a readable-by-others index is never used', async () => {
  const snap = require('./backupsnapshot');
  const w = world();
  try {
    const one = part({ id: 'hslow' }, 0);
    let clock = 1000;
    let haveNow = 0;
    const inputs = [];
    let answer = null;
    let headsAsked = 0;
    // Every HEAD takes a minute on the check's own clock; the limit is two.
    const slow = async (url, o) => { headsAsked++; haveNow += 60 * 1000; return heads(new Set())(url, o); };
    const d = depsFor(w, { org: () => 'org1', now: () => clock, macRequest: haveOr([one]), fetch: slow, haveClock: () => haveNow,
      takeSnapshot: async (input) => { inputs.push(input); return answer(input); } });
    const file = path.join(d.root, 'handover', 'send-hslow.index.json');
    const st = hs.newSendState();
    const many = (i) => new Map(Array.from({ length: 20 }, (_, n) => [String(n).padStart(64, 'a'), { key: `handover/org1/hslow/o${n}`, lockedUntilMs: null, memberKeyId: snap.memberKeyIdOf(i.memberPk), size: 100 }]));
    answer = (i) => ({ ok: false, because: 'HTTP 503', bucket: 'b1', added: many(i) });
    await hs.tick(st, d);
    clock += hs.RETRY_MS + 1;
    answer = () => ({ ok: false, because: 'HTTP 503' });
    await hs.tick(st, d);
    // Each HEAD moves the check's clock a minute as it starts: the first two start inside the two-minute limit and are
    // confirmed; the third starts at it and the check stops. The other 18 are uploaded again.
    assert.equal(inputs[1].index.size, 2, 'over the limit: only what was confirmed is reused');
    assert.ok(headsAsked <= 16, `stopped asking at the limit (${headsAsked} HEADs)`);
    assert.equal(fs.existsSync(file), true, 'the index stays for a later check');
    // CONTROL: a quick store answers every HEAD, and the index is used.
    d.fetch = heads(new Set());
    clock += hs.RETRY_MS + 1;
    await hs.tick(st, d);
    assert.equal(inputs[2].index.size, 20);
    if (process.platform !== 'win32') {
      fs.chmodSync(file, 0o644);
      clock += hs.RETRY_MS + 1;
      await hs.tick(st, d);
      assert.equal(inputs[3].index, undefined, 'an index others can read is not used');
      assert.equal(fs.existsSync(file), false, 'and is removed');
    }
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('kosmos#8738: an index the snapshot found stale is not offered again in this run, even if its file could not be removed', async () => {
  const snap = require('./backupsnapshot');
  const w = world();
  try {
    const one = part({ id: 'hstale' }, 0);
    let clock = 1000;
    const inputs = [];
    let answer = null;
    const d = depsFor(w, { org: () => 'org1', now: () => clock, macRequest: haveOr([one]), fetch: heads(new Set()),
      takeSnapshot: async (input) => { inputs.push(input); return answer(input); } });
    const file = path.join(d.root, 'handover', 'send-hstale.index.json');
    const st = hs.newSendState();
    answer = (i) => ({ ok: false, because: 'HTTP 503', bucket: 'b1', added: new Map([['a'.repeat(64), { key: 'handover/org1/hstale/oa', lockedUntilMs: null, memberKeyId: snap.memberKeyIdOf(i.memberPk), size: 100 }]]) });
    await hs.tick(st, d);
    const kept = fs.readFileSync(file);
    clock += hs.RETRY_MS + 1;
    answer = () => ({ ok: false, staleIndex: true, because: 'stale' });
    await hs.tick(st, d);
    assert.equal(inputs[1].index.size, 1);
    fs.writeFileSync(file, kept, { mode: 0o600 });   // as if removing it had failed
    clock += hs.RETRY_MS + 1;
    answer = () => ({ ok: false, because: 'HTTP 503' });
    await hs.tick(st, d);
    assert.equal(inputs[2].index, undefined, 'not offered again');
    assert.ok(!inputs[2].namingKey.equals(inputs[0].namingKey));
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('kosmos#8738: an index for another part, another member key, or older than a day is removed, never used', async () => {
  const snap = require('./backupsnapshot');
  const variants = [
    ['a new seal_pub (another part)', (one) => Object.assign(one, part({ id: 'hrule' }, 0)), null],
    ['another agent list under the same key (another part)', (one) => part({ id: 'hrule', seal_pub: one.seal_pub, agents: ['ledger'] }, 0), null],   // the same agent by machine name: another key
    ['another member key in the file', null, (j) => Object.assign(j, { memberKeyId: '0'.repeat(32) })],
    ['born more than a day ago', null, (j) => Object.assign(j, { born: j.born - 24 * 60 * 60 * 1000 })],
    ['an object key outside this hand-over', null, (j) => Object.assign(j, { entries: [[j.entries[0][0], 'handover/org1/other/oa', 100]] })],
    ['a chunk name the snapshot never makes', null, (j) => Object.assign(j, { entries: [['Z'.repeat(64), j.entries[0][1], 100]] })],
    ['CONTROL: unchanged', null, null],
  ];
  for (const [why, changePart, changeFile] of variants) {
    const w = world();
    try {
      let one = part({ id: 'hrule' }, 0);
      let clock = 1000;   // the tie was signed at 0; a day later it would be refused for age, not for the index
      const inputs = [];
      const d = depsFor(w, { org: () => 'org1', now: () => clock, macRequest: async (m, route, body) => haveOr([one])(m, route, body), fetch: heads(new Set()),
        takeSnapshot: async (input) => { inputs.push(input); return { ok: false, because: 'HTTP 503', bucket: 'b1',
          added: new Map([['a'.repeat(64), { key: 'handover/org1/hrule/oa', lockedUntilMs: null, memberKeyId: snap.memberKeyIdOf(input.memberPk), size: 100 }]]) }; } });
      const file = path.join(d.root, 'handover', 'send-hrule.index.json');
      const st = hs.newSendState();
      await hs.tick(st, d);
      if (changePart) one = changePart(one);
      if (changeFile) fs.writeFileSync(file, JSON.stringify(changeFile(JSON.parse(fs.readFileSync(file, 'utf8')))));
      clock += hs.RETRY_MS + 1;
      await hs.tick(changePart ? hs.newSendState() : st, d);
      if (why.startsWith('CONTROL')) { assert.equal(inputs[1].index.size, 1, why); continue; }
      assert.ok(inputs[1], why + ': the second try ran');
      assert.equal(inputs[1].index, undefined, why);
      assert.ok(!inputs[1].namingKey.equals(inputs[0].namingKey), why + ': a new naming key');
    } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
  }
});

test('kosmos#8738: entries an earlier try stored under another bucket are not carried into a try whose grants name a new one', async () => {
  const snap = require('./backupsnapshot');
  const w = world();
  try {
    const one = part({ id: 'hbkt' }, 0);
    let clock = 1000;
    let answer = null;
    // Every HEAD answers 500 (unclear, unlike a 403, which now says gone): nothing is confirmed, so the next try is given no index and carries the file's entries.
    const d = depsFor(w, { org: () => 'org1', now: () => clock, macRequest: haveOr([one]), fetch: async () => ({ status: 500, headers: new Headers() }),
      takeSnapshot: async (input) => answer(input) });
    const file = path.join(d.root, 'handover', 'send-hbkt.index.json');
    const st = hs.newSendState();
    const e = (n, i) => [n.repeat(64), { key: `handover/org1/hbkt/o${n}`, lockedUntilMs: null, memberKeyId: snap.memberKeyIdOf(i.memberPk), size: 100 }];
    answer = (i) => ({ ok: false, because: 'HTTP 503', bucket: 'b1', added: new Map([e('a', i)]) });
    await hs.tick(st, d);
    clock += hs.RETRY_MS + 1;
    answer = (i) => ({ ok: false, because: 'HTTP 503', bucket: 'b2', added: new Map([e('c', i)]) });
    await hs.tick(st, d);
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepEqual([j.bucket, j.entries.map((x) => x[0])], ['b2', ['c'.repeat(64)]], 'only this try\'s chunks, under b2');
    // CONTROL: the same bucket carries the earlier entries.
    clock += hs.RETRY_MS + 1;
    answer = (i) => ({ ok: false, because: 'HTTP 503', bucket: 'b2', added: new Map([e('d', i)]) });
    await hs.tick(st, d);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).entries.map((x) => x[0]).sort(), ['c'.repeat(64), 'd'.repeat(64)]);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('kosmos#8738: a final failure, or a manifest grant that was answered, drops the index', async () => {
  const w = world();
  try {
    const one = part({ id: 'hfin' }, 0);
    let clock = 1000;
    const snap = require('./backupsnapshot');
    let answer = null;
    const d = depsFor(w, { org: () => 'org1', now: () => clock, macRequest: haveOr([one]), fetch: heads(new Set()),
      takeSnapshot: async (input) => answer(input) });
    const file = path.join(d.root, 'handover', 'send-hfin.index.json');
    const stored = (i) => new Map([['e'.repeat(64), { key: 'handover/org1/hfin/oe', lockedUntilMs: null, memberKeyId: snap.memberKeyIdOf(i.memberPk), size: 100 }]]);
    answer = (i) => ({ ok: false, because: 'HTTP 503', bucket: 'b1', added: stored(i) });
    const st = hs.newSendState();
    await hs.tick(st, d);
    assert.equal(fs.existsSync(file), true, 'CONTROL: a counted failure keeps it');
    clock += hs.RETRY_MS + 1;
    answer = (i) => ({ ok: false, final: true, because: 'refused for good', bucket: 'b1', added: stored(i) });
    await hs.tick(st, d);
    assert.equal(fs.existsSync(file), false, 'a final failure drops it');

    const two = part({ id: 'hman' }, 0);
    const d2 = depsFor(w, { org: () => 'org1', now: () => clock, macRequest: haveOr([two]), fetch: heads(new Set()),
      takeSnapshot: async (input) => answer(input) });
    const file2 = path.join(d2.root, 'handover', 'send-hman.index.json');
    const s2 = hs.newSendState();
    answer = (i) => ({ ok: false, because: 'HTTP 503', bucket: 'b1', added: new Map([['f'.repeat(64), { key: 'handover/org1/hman/of', lockedUntilMs: null, memberKeyId: snap.memberKeyIdOf(i.memberPk), size: 100 }]]) });
    await hs.tick(s2, d2);
    assert.equal(fs.existsSync(file2), true);
    // A manifest grant refused outright (no resend) leaves the record packing: the index stays for the next try.
    clock += hs.RETRY_MS + 1;
    answer = () => ({ ok: false, because: 'refused (HTTP 429)', grantSpent: false });
    await hs.tick(s2, d2);
    assert.equal(fs.existsSync(file2), true, 'a refused manifest grant keeps it');
    clock += hs.RETRY_MS + 1;
    answer = () => ({ ok: false, because: 'the manifest upload failed', grantSpent: true, resend: { bytes: Buffer.from('sealed'), bucket: 'b1', chunks: [{ key: 'handover/org1/hman/of', lockedUntilMs: null }] } });
    await hs.tick(s2, d2);
    assert.equal(fs.existsSync(file2), false, 'the record is packed: no later try adds to that pack');

    // A manifest grant whose answer was lost (grantSpent unknown) is sent again from its kept manifest: dropped too.
    const three = part({ id: 'hlost' }, 0);
    const d3 = depsFor(w, { org: () => 'org1', now: () => clock, macRequest: haveOr([three]), fetch: heads(new Set()),
      takeSnapshot: async (input) => answer(input) });
    const file3 = path.join(d3.root, 'handover', 'send-hlost.index.json');
    const s3 = hs.newSendState();
    answer = (i) => ({ ok: false, because: 'HTTP 503', bucket: 'b1', added: new Map([['b'.repeat(64), { key: 'handover/org1/hlost/og', lockedUntilMs: null, memberKeyId: snap.memberKeyIdOf(i.memberPk), size: 100 }]]) });
    await hs.tick(s3, d3);
    assert.equal(fs.existsSync(file3), true);
    clock += hs.RETRY_MS + 1;
    answer = () => ({ ok: false, because: 'no answer to the manifest grant', resend: { bytes: Buffer.from('sealed'), bucket: 'b1', chunks: [{ key: 'handover/org1/hlost/og', lockedUntilMs: null }] } });
    await hs.tick(s3, d3);
    assert.equal(fs.existsSync(file3), false, 'a lost manifest answer drops it as well');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a coordinator refusal no retry can change is final, in this module\'s words; 8 failed attempts are too', async () => {
  const w = world();
  try {
    let clock = 0;
    let answer = { ok: false, because: 'Kosmos+ refused (HTTP 413 on /v1/mac/org/handover/grant, code handover_too_big)', code: 'handover_too_big', status: 413 };
    const parts = [part({ id: 'ho1' }, 0)];
    const d = depsFor(w, { org: () => 'org1', now: () => clock,
      macRequest: async () => ({ ok: true, data: { handovers: parts } }),
      takeSnapshot: async () => answer });
    const state = hs.newSendState();
    await hs.tick(state, d);
    assert.deepEqual(hs.notice(state), { agents: ['Ledger'], stopped: 'the agents are larger than one hand-over can carry' });
    assert.equal(JSON.stringify(hs.notice(state)).includes('HTTP'), false, 'no coordinator text reaches the screen');
    // The ceiling: a failure that is neither final nor retryLater, every hour.
    const s2 = hs.newSendState();
    answer = { ok: false, because: 'Kosmos+ refused (HTTP 503 on /v1/mac/org/handover/grant)' };
    const d2 = Object.assign({}, d, { root: path.join(w.base, 'data2') });   // its own decisions file: the first part's final is kept on disk
    for (let i = 1; i < hs.MAX_ATTEMPTS; i++) { await hs.tick(s2, d2); assert.equal(hs.notice(s2).stopped, undefined, 'attempt ' + i); clock += hs.RETRY_MS + 1; }
    await hs.tick(s2, d2);
    assert.match(hs.notice(s2).stopped, /tried 8 times/);
    // A changed part starts again from nothing.
    parts[0] = part({ id: 'ho1' }, 0);
    answer = { ok: true };
    assert.equal((await hs.tick(s2, d2)).ok, true);
    assert.equal(hs.notice(s2).stopped, undefined);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('leaving the company clears the notice at the next tick', async () => {
  const state = { running: false, failed: new Map(), retryAt: new Map(), attempts: new Map(), soft: new Map(), packed: new Set(), loaded: new Set(), open: [{ id: 'h1', agents: ['Ledger'] }] };
  assert.deepEqual(hs.notice(state), { agents: ['Ledger'] });
  await hs.tick(state, { org: () => null, macRequest: async () => { throw new Error('not asked'); } });
  assert.equal(hs.notice(state), null);
});

test('a tick sends only where orgenroll.mayReport allows: enrolled here with no accepted words asks nothing', async () => {
  const oe = require('./orgenroll');
  const keep = { mayReport: oe.mayReport, readEnrollment: oe.readEnrollment };
  let asked = 0;
  const macRequest = async () => { asked++; return { ok: true, data: { handovers: [] } }; };
  try {
    oe.readEnrollment = () => ({ org: { id: 'org1' }, world: 'w' });
    oe.mayReport = () => false;   // enrolled, words not accepted here
    assert.deepEqual(await hs.tick(hs.newSendState(), { macRequest }), { ok: true, none: true });
    assert.equal(asked, 0);
    oe.mayReport = () => true;    // CONTROL: the same record, words accepted
    await hs.tick(hs.newSendState(), { macRequest });
    assert.equal(asked, 1);
  } finally { Object.assign(oe, keep); }
});

test('a tick asks nothing when this computer is not in a company, and never runs twice at once', async () => {
  let asked = 0;
  const d = { org: () => null, macRequest: async () => { asked++; return { ok: true, data: { handovers: [] } }; } };
  assert.deepEqual(await hs.tick(hs.newSendState(), d), { ok: true, none: true });
  assert.equal(asked, 0);
  assert.deepEqual(await hs.tick(Object.assign(hs.newSendState(), { running: true }), { org: () => 'org1', macRequest: d.macRequest }), { skipped: true });
  assert.equal(asked, 0);
  // A refused /mine (an older connector, say) packs nothing.
  let took = 0;
  assert.equal((await hs.tick(hs.newSendState(), { org: () => 'org1', macRequest: async () => ({ ok: false, notSent: true, because: 'down' }), takeSnapshot: async () => { took++; return { ok: true }; } })).because, 'down');
  assert.equal(took, 0);
});

test('the tick is off unless KOSMOS_ORG_HANDOVER=1', () => {
  assert.equal(hs.enabled({}), false);
  assert.equal(hs.enabled({ KOSMOS_ORG_HANDOVER: '0' }), false);
  assert.equal(hs.startHere({}), null);
  assert.equal(hs.enabled({ KOSMOS_ORG_HANDOVER: ' 1 ' }), true);
});

test('the notice lists every open send part\'s agents, with a stopped pack\'s reason', async () => {
  const k = sealPub();
  const state = hs.newSendState();
  assert.equal(hs.notice(state), null);
  const d = { org: () => 'org1', macRequest: async () => ({ ok: true, data: { handovers: [
    { id: 'h1', side: 'send', state: 'packed', seal_pub: k, agents: ['Ledger'] },
    { id: 'h2', side: 'receive', state: 'packing', seal_pub: k, agents: ['Other'] },
    { id: 'h3', side: 'send', state: 'requested', seal_pub: null, agents: ['Scout', 'Ledger'] },
  ] } }) };
  await hs.tick(state, d);
  assert.deepEqual(hs.notice(state), { agents: ['Ledger', 'Scout'] });
  state.failed.set('h3', { key: 'x', because: 'no folder' });
  assert.deepEqual(hs.notice(state), { agents: ['Ledger', 'Scout'], stopped: 'no folder' });
  // Nothing open: nothing said.
  await hs.tick(state, { org: () => 'org1', macRequest: async () => ({ ok: true, data: { handovers: [] } }) });
  assert.equal(hs.notice(state), null);
});

test('round 3: an agent folder holding other work is refused; a pack over the cap is refused before anything is sent', async () => {
  const w = world();
  try {
    // The agent's recorded folder is the parent of the workers folder.
    const holdsWorkers = await hs.packInput(part(), 'org1', depsFor(w, { workerDir: () => w.base,
      inputsHere: () => ({ protect: [], workersDir: w.workers, agents: [], projects: [], sessions: () => [] }) }));
    assert.match(holdsWorkers.because, /holds other work/);
    assert.equal(holdsWorkers.final, true);
    // Another agent's folder inside this one.
    fs.mkdirSync(path.join(w.workers, 'ledger', 'nested'), { recursive: true });
    const holdsAgent = await hs.packInput(part(), 'org1', depsFor(w, {
      inputsHere: () => ({ protect: [], workersDir: w.workers, agents: [{ id: 'other', dir: path.join(w.workers, 'ledger', 'nested') }], projects: [], sessions: () => [] }) }));
    assert.match(holdsAgent.because, /holds other work/);
    // A project inside it.
    const holdsProject = await hs.packInput(part(), 'org1', depsFor(w, {
      inputsHere: () => ({ protect: [], workersDir: w.workers, agents: [], projects: [{ slug: 'p', folder: path.join(w.workers, 'ledger', 'nested') }], sessions: () => [] }) }));
    assert.match(holdsProject.because, /holds other work/);
    // CONTROL: its own folder, with itself listed among the agents, packs.
    assert.equal((await hs.packInput(part(), 'org1', depsFor(w, {
      inputsHere: () => ({ protect: [], workersDir: w.workers, agents: [{ id: 'ledger', dir: path.join(w.workers, 'ledger') }], projects: [], sessions: () => [] }) }))).ok, true);
    // Over the cap: refused, final, in this module's words.
    const big = await hs.packInput(part(), 'org1', depsFor(w, { maxPackBytes: 10 }));
    assert.equal(big.final, true);
    assert.match(big.because, /larger than one hand-over can carry/);
    assert.equal((await hs.packInput(part(), 'org1', depsFor(w, { maxPackBytes: 10 * 1024 * 1024 }))).ok, true, 'CONTROL: under the cap');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('round 3: retryLater is not counted; "too big" after a try that uploaded says so; a restart keeps the count and a final reason', async () => {
  const w = world();
  try {
    let clock = 0;
    let answer = { ok: false, retryLater: true, because: 'network' };
    const parts = [part({ id: 'ho9' }, 0)];
    const d = depsFor(w, { org: () => 'org1', now: () => clock, macRequest: async () => ({ ok: true, data: { handovers: parts } }), takeSnapshot: async () => answer });
    const fresh = () => (hs.newSendState());
    let st = fresh();
    for (let i = 0; i < 12; i++) { await hs.tick(st, d); clock += hs.SOFT_RETRY_MS + 1; }
    assert.equal(st.attempts.get('ho9'), 0, 'twelve network refusals counted none');
    answer = { ok: false, because: 'Kosmos+ refused (HTTP 503 on /v1/mac/org/handover/grant)', added: new Map([['c1', {}]]) };   // it had uploaded
    await hs.tick(st, d);
    assert.equal(st.attempts.get('ho9'), 1);
    st = fresh();   // a restart
    clock += hs.RETRY_MS + 1;
    answer = { ok: false, because: 'Kosmos+ refused (HTTP 413 on /v1/mac/org/handover/grant, code handover_too_big)', code: 'handover_too_big', status: 413 };
    await hs.tick(st, d);
    assert.equal(st.attempts.get('ho9'), 2, 'the count came back from disk');
    assert.match(hs.notice(st).stopped, /an earlier try used up the room/);
    st = fresh();   // another restart: the final reason is kept, and nothing is tried
    let took = 0;
    await hs.tick(st, Object.assign({}, d, { takeSnapshot: async () => { took++; return { ok: true }; } }));
    assert.equal(took, 0);
    assert.match(hs.notice(st).stopped, /an earlier try used up the room/);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('round 4: memory notes survive the transcript cap; retryLater ends after MAX_SOFT in a row', async () => {
  // Newest first alone would take new + older (60 of 60) and drop the memory note.
  const st = { 'a/new.jsonl': [30, 300], 'a/older.jsonl': [30, 200], 'a/memory/notes.md': [30, 1] };
  const roots = [{ name: 'sessions/x/claude', path: '/r/a', only: ['memory/notes.md', 'new.jsonl', 'older.jsonl'] }];
  const kept = hs.trimSessions(roots, 60, { stat: (p) => { const rel = path.relative('/r', p).split(path.sep).join('/'); const v = st[rel]; if (!v) throw new Error('nope'); return { isFile: () => true, size: v[0], mtimeMs: v[1] }; } });
  assert.deepEqual(kept[0].only, ['memory/notes.md', 'new.jsonl'], 'the old memory note first, then the newest transcript');
  const w = world();
  try {
    let clock = 0;
    const d = depsFor(w, { org: () => 'org1', now: () => clock, macRequest: async () => ({ ok: true, data: { handovers: [part({ id: 'hsoft' }, 0)] } }),
      takeSnapshot: async () => ({ ok: false, retryLater: true, because: 'quota' }) });
    const s1 = hs.newSendState();
    for (let i = 1; i < hs.MAX_SOFT; i++) { await hs.tick(s1, d); assert.equal(hs.notice(s1) && hs.notice(s1).stopped, undefined, 'soft ' + i); clock += hs.SOFT_RETRY_MS + 1; }
    await hs.tick(s1, d);
    assert.match(hs.notice(s1).stopped, /kept asking this computer to wait/);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('round 5: a counted failure ends a retryLater run; old decision files are swept; a failed /mine clears the notice', async () => {
  const w = world();
  try {
    let clock = 0;
    let answer = { ok: false, retryLater: true, because: 'quota' };
    const d = depsFor(w, { org: () => 'org1', now: () => clock, macRequest: async () => ({ ok: true, data: { handovers: [part({ id: 'hrun' }, 0)] } }), takeSnapshot: async () => answer });
    const st = hs.newSendState();
    for (let i = 1; i < hs.MAX_SOFT; i++) { await hs.tick(st, d); clock += hs.RETRY_MS + 1; }
    answer = { ok: false, because: 'HTTP 503' };   // counted: the run of waits ends
    await hs.tick(st, d); clock += hs.RETRY_MS + 1;
    answer = { ok: false, retryLater: true, because: 'quota' };
    await hs.tick(st, d);
    assert.equal(hs.notice(st).stopped, undefined, 'not final: the run started again');
    // Sweep: an unlisted decision file a day old goes; a listed one stays.
    const dir = path.join(w.base, 'data', 'handover');
    fs.mkdirSync(dir, { recursive: true });
    for (const id of ['gone', 'kept']) fs.writeFileSync(path.join(dir, `send-${id}.json`), '{}');
    const old = (Date.now() - 2 * 86400 * 1000) / 1000;
    for (const id of ['gone', 'kept']) fs.utimesSync(path.join(dir, `send-${id}.json`), old, old);
    hs.sweepSends(new Set(['kept']), Date.now(), path.join(w.base, 'data'));
    assert.equal(fs.existsSync(path.join(dir, 'send-gone.json')), false);
    assert.equal(fs.existsSync(path.join(dir, 'send-kept.json')), true);
    // A failed /mine: the old line goes.
    const s2 = hs.newSendState();
    s2.open = [{ id: 'h1', agents: ['Ledger'] }];
    await hs.tick(s2, { org: () => 'org1', macRequest: async () => ({ ok: false, because: 'down' }) });
    assert.equal(hs.notice(s2), null);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('round 5: too big after an uncounted try that uploaded says the earlier try used up the room', async () => {
  const w = world();
  try {
    let clock = 0;
    let answer = { ok: false, retryLater: true, because: 'network', added: new Map([['c1', {}]]) };   // uploaded, then a network refusal
    const d = depsFor(w, { org: () => 'org1', now: () => clock, macRequest: async () => ({ ok: true, data: { handovers: [part({ id: 'hspent' }, 0)] } }), takeSnapshot: async () => answer });
    const st = hs.newSendState();
    await hs.tick(st, d);
    clock += hs.SOFT_RETRY_MS + 1;
    answer = { ok: false, because: 'Kosmos+ refused (HTTP 413 on /v1/mac/org/handover/grant, code handover_too_big)', code: 'handover_too_big', status: 413 };
    await hs.tick(st, d);
    assert.equal(st.attempts.get('hspent'), 1, 'the first counted try');
    assert.match(hs.notice(st).stopped, /an earlier try used up the room/);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('round 6: wrong state after a try that uploaded says the pack may be half sent', async () => {
  const w = world();
  try {
    let clock = 0;
    let answer = { ok: false, because: 'HTTP 503', added: new Map([['c1', {}]]) };
    const d = depsFor(w, { org: () => 'org1', now: () => clock, macRequest: async () => ({ ok: true, data: { handovers: [part({ id: 'hhalf' }, 0)] } }), takeSnapshot: async () => answer });
    const st = hs.newSendState();
    await hs.tick(st, d);
    clock += hs.RETRY_MS + 1;
    answer = { ok: false, because: 'Kosmos+ refused (HTTP 409 on /v1/mac/org/handover/manifest, code handover_wrong_state)', code: 'handover_wrong_state', status: 409 };
    await hs.tick(st, d);
    assert.match(hs.notice(st).stopped, /may have left the pack half sent/);
    // CONTROL: with nothing granted before, it is the hand-over that is no longer open.
    const w2 = world();
    try {
      const d2 = depsFor(w2, { org: () => 'org1', now: () => clock, macRequest: async () => ({ ok: true, data: { handovers: [part({ id: 'hclosed' }, 0)] } }), takeSnapshot: async () => answer });
      const s2 = hs.newSendState();
      await hs.tick(s2, d2);
      assert.equal(hs.notice(s2).stopped, 'the hand-over is no longer open');
    } finally { fs.rmSync(w2.base, { recursive: true, force: true }); }
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('round 7: a try the board stopped part way counts, and may have used the room; a missing folder is retried', async () => {
  const w = world();
  try {
    let clock = 0;
    const one = part({ id: 'hdied' }, 0);   // one part: part() makes a new key each call, which would read as a changed part
    const d = depsFor(w, { org: () => 'org1', now: () => clock, macRequest: async () => ({ ok: true, data: { handovers: [one] } }),
      takeSnapshot: async () => { throw new Error('the board stopped'); } });
    // The board dies inside take: the tick's catch stands in for the process ending.
    await hs.tick(hs.newSendState(), d);
    const after = hs.newSendState();   // a restart
    const d2 = Object.assign({}, d, { takeSnapshot: async () => ({ ok: false, because: 'Kosmos+ refused (HTTP 413 on /v1/mac/org/handover/grant, code handover_too_big)', code: 'handover_too_big', status: 413 }) });
    await hs.tick(after, d2);
    assert.equal(after.attempts.get('hdied'), 2, 'the stopped try counted');
    assert.match(hs.notice(after).stopped, /an earlier try used up the room/);
    assert.match(hs.notice(after).stopped, /cancel this hand-over and start a new one/);
    // A folder that cannot be found now is an ordinary try, not final.
    const p = await hs.packInput(part(), 'org1', depsFor(w, { workerDir: (n) => path.join(w.base, 'unmounted', n) }));
    assert.equal(p.final, undefined);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('kosmos#8733: never packs to a key the successor\'s computer did not sign; what may pass later waits, the rest is final', async () => {
  const w = world();
  try {
    // CONTROL: the tied part packs, so each refusal below is the tie's.
    assert.equal((await hs.packInput(part(), 'org1', depsFor(w))).ok, true);
    const other = crypto.generateKeyPairSync('ed25519');
    const t = Math.floor(Date.now() / 1000);
    const cases = [
      ['signed by another computer (the coordinator swapping in its own key)', (p) => ({ seal_sig: seal.signSeal(p.id, p.seal_pub, other.privateKey) }), /not signed by the colleague's own computer/],
      ['no signature', () => ({ seal_sig: null }), /did not sign the key/],
      // kosmos#8764: the successor is the RECORD's, so Kosmos+ renaming seal_member changes nothing (see the test below);
      // a record escrowd signed for another colleague meets that colleague's history, which is not the one relayed.
      ['a record naming another colleague', (p) => ({ record: signedRecord(p, t, { to: 'm-other' }) }), /could not be checked/],
      ['a history of another company', () => ({ seal_history: signedHistory('org2', 'm-succ', SUCC.publicKey, t) }), /could not be checked/],
      ['a history escrowd did not sign', (p) => ({ seal_history: Object.assign({}, p.seal_history, { signature: Buffer.alloc(64).toString('base64url') }) }), /could not be checked/],
      ['a backfilled entry (escrowd never upgrades it)', () => ({ seal_history: signedHistory('org1', 'm-succ', SUCC.publicKey, t, { backfill: true }) }), /carried over from before/],
    ];
    for (const [why, patch, re] of cases) {
      const p = part();
      const r = await hs.packInput(Object.assign(p, patch(p)), 'org1', depsFor(w));
      assert.equal(r.ok, false, why);
      assert.equal(r.final, true, why);
      assert.equal(r.input, undefined, `${why}: nothing to pack`);
      assert.match(r.because, re, why);
    }
    // May pass later: a retryLater (bounded by MAX_SOFT), never packed meanwhile.
    const waits = [
      ['escrowd could not be asked', () => ({ seal_history: null }), /could not get its device keys/],
      ['another computer named as the signer, which escrowd does not list for the successor', (p) => ({ seal_sig: seal.signSeal(p.id, p.seal_pub, other.privateKey), seal_signer: seal.keyHex(other.publicKey) }), /not been enrolled by your company's admins yet/],
      ['a history dated ahead of this computer\'s clock', () => ({ seal_history: signedHistory('org1', 'm-succ', SUCC.publicKey, t + 3600) }), /dated in the future/],
    ];
    for (const [why, patch, re] of waits) {
      const p = part();
      const r = await hs.packInput(Object.assign(p, patch(p)), 'org1', depsFor(w));
      assert.deepEqual([r.ok, r.retryLater, r.final, r.input], [false, true, undefined, undefined], why);
      assert.match(r.because, re, why);
    }
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('kosmos#8733: a run of the tie\'s waits ends when the key checks out, and running out says why', async () => {
  const w = world();
  try {
    let clock = 0;
    const one = part({ id: 'htie' }, 0);
    const waiting = Object.assign({}, one, { seal_history: null });
    let rows = [waiting];
    let answer = { ok: false, retryLater: true, because: 'network' };
    const d = depsFor(w, { org: () => 'org1', now: () => clock, macRequest: async () => ({ ok: true, data: { handovers: rows } }), takeSnapshot: async () => answer });
    const st = hs.newSendState();
    // MAX_TIE_SOFT - 1 waits for escrowd: not final yet.
    for (let i = 0; i < hs.MAX_TIE_SOFT - 1; i++) { await hs.tick(st, d); clock += hs.SOFT_RETRY_MS + 1; }
    assert.equal(st.tieSoft.get('htie'), hs.MAX_TIE_SOFT - 1);
    assert.equal(st.soft.get('htie') || 0, 0, 'the tie\'s waits are not the network run');
    assert.equal(hs.notice(st).stopped, undefined);
    // The key now checks out; the pack then meets a network refusal. Its run starts from one, not from MAX_SOFT.
    rows = [Object.assign({}, one, { seal_history: signedHistory('org1', 'm-succ', SUCC.publicKey, Math.floor(clock / 1000)),
      own_history: signedHistory('org1', 'm-leave', LEAVER.publicKey, Math.floor(clock / 1000)) })];   // escrowd answers now; the histories made at 0 have aged a day
    await hs.tick(st, d);
    assert.equal(st.soft.get('htie'), 1, 'the tie\'s waits do not count against the network run');
    assert.equal(st.tieSoft.get('htie') || 0, 0, 'the key checked out: its waits are over');
    assert.equal(hs.notice(st).stopped, undefined);
    // CONTROL: a network run alone still ends at MAX_SOFT (the reset is only after the tie's waits).
    for (let i = 1; i < hs.MAX_SOFT; i++) { clock += hs.SOFT_RETRY_MS + 1; await hs.tick(st, d); }
    assert.match(hs.notice(st).stopped || '', /kept asking this computer to wait/);
    // Running out of tie waits says the cause, not "kept asking".
    const st2 = hs.newSendState();
    const d2 = Object.assign({}, d, { root: path.join(w.base, 'data2'), macRequest: async () => ({ ok: true, data: { handovers: [Object.assign({}, part({ id: 'htie2' }, 0), { seal_history: null,
      // kosmos#8764: escrowd answers this computer's own history fresh on every poll, so the wait below is the successor's.
      own_history: signedHistory('org1', 'm-leave', LEAVER.publicKey, Math.floor(clock / 1000)) })] } }) });
    for (let i = 0; i < hs.MAX_TIE_SOFT; i++) { await hs.tick(st2, d2); clock += hs.SOFT_RETRY_MS + 1; }
    assert.match(hs.notice(st2).stopped || '', /could not get its device keys.*did not change for a day/);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('kosmos#8733 review 3: a restart in a run of the tie\'s waits keeps the count, and the network run starts on its own', async () => {
  const w = world();
  try {
    let clock = 0;
    const one = part({ id: 'hrst' }, 0);
    let rows = [Object.assign({}, one, { seal_history: null })];
    const answer = { ok: false, retryLater: true, because: 'network' };
    const d = depsFor(w, { org: () => 'org1', now: () => clock, macRequest: async () => ({ ok: true, data: { handovers: rows } }), takeSnapshot: async () => answer });
    const st = hs.newSendState();
    for (let i = 0; i < hs.MAX_TIE_SOFT - 2; i++) { await hs.tick(st, d); clock += hs.SOFT_RETRY_MS + 1; }
    // The board restarts: a new state, read back from the decisions file.
    const st2 = hs.newSendState();
    await hs.tick(st2, d);
    assert.equal(st2.tieSoft.get('hrst'), hs.MAX_TIE_SOFT - 1, 'the tie\'s count came back from disk and went on');
    // The key checks out; two network refusals then count 1 and 2, not 23 and 24.
    rows = [one];
    clock += hs.SOFT_RETRY_MS + 1; await hs.tick(st2, d);
    clock += hs.SOFT_RETRY_MS + 1; await hs.tick(st2, d);
    assert.equal(st2.soft.get('hrst'), 2);
    assert.equal(hs.notice(st2).stopped, undefined, 'not ended early');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('kosmos#8733 review 3: waits and passes taking turns still end, at MAX_SOFT network refusals', async () => {
  const w = world();
  try {
    let clock = 0;
    const one = part({ id: 'halt' }, 0);
    let n = 0;
    const d = depsFor(w, { org: () => 'org1', now: () => clock,
      macRequest: async () => ({ ok: true, data: { handovers: [(n++ % 2) ? one : Object.assign({}, one, { seal_history: null })] } }),
      takeSnapshot: async () => ({ ok: false, retryLater: true, because: 'network' }) });
    const st = hs.newSendState();
    for (let i = 0; i < 2 * hs.MAX_SOFT + 2 && !(hs.notice(st) || {}).stopped; i++) { await hs.tick(st, d); clock += hs.SOFT_RETRY_MS + 1; }
    assert.match((hs.notice(st) || {}).stopped || '', /kept asking this computer to wait/, 'bounded');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('kosmos#8733 review 4: the key checking out ends its waits even when a later step then fails', async () => {
  const w = world();
  try {
    let clock = 0;
    const one = part({ id: 'hlater' }, 0);
    let rows = [Object.assign({}, one, { seal_history: null })];
    let survey = { ok: true, agents: [] };
    const d = depsFor(w, { org: () => 'org1', now: () => clock, macRequest: async () => ({ ok: true, data: { handovers: rows } }),
      takeSnapshot: async () => ({ ok: true }) });
    const st = hs.newSendState();
    for (let i = 0; i < 5; i++) { await hs.tick(st, d); clock += hs.SOFT_RETRY_MS + 1; }
    assert.equal(st.tieSoft.get('hlater'), 5);
    // The key checks out; the agents on this computer then cannot be read (a retryLater after the check).
    rows = [one];
    const d2 = Object.assign({}, d, { survey: () => ({ ok: false, because: 'busy' }) });
    await hs.tick(st, d2);
    assert.equal(st.tieSoft.get('hlater') || 0, 0, 'the check passed, so its waits are over');
    assert.equal(st.soft.get('hlater'), 1, 'the survey refusal counts in the network run');
    void survey;
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('kosmos#8738: a mixed-case agent\'s own folder is not "another agent\'s"; a thrown tick backs off', async () => {
  const w = world();
  try {
    // inputsHere lists the agent twice: by its profile key (lowercased) and by its folder's own name. Both are THIS
    // agent's folder, so it packs; before, the id comparison refused it for good as "holds other work".
    const own = path.join(w.workers, 'ledger');
    const twice = () => ({ protect: [], workersDir: w.workers, agents: [{ id: 'ledger', dir: own }, { id: 'Ledger', dir: own }], projects: [], sessions: () => [] });
    const p = await hs.packInput(part({ agents: ['Ledger'] }), 'org1', depsFor(w, { inputsHere: twice }));
    assert.equal(p.ok, true, p.because);
    // CONTROL: another agent's folder inside this one is still refused.
    fs.mkdirSync(path.join(own, 'nested'), { recursive: true });
    const holds = await hs.packInput(part(), 'org1', depsFor(w, { inputsHere: () => ({ protect: [], workersDir: w.workers, agents: [{ id: 'ledger', dir: own }, { id: 'other', dir: path.join(own, 'nested') }], projects: [], sessions: () => [] }) }));
    assert.match(holds.because, /holds other work/);
    // A tick that throws waits SOFT_RETRY_MS before the next.
    let clock = 0, calls = 0;
    const d = depsFor(w, { org: () => 'org1', now: () => clock, macRequest: async () => { calls++; throw new Error('boom'); } });
    const st = hs.newSendState();
    await hs.tick(st, d);
    await hs.tick(st, d);
    assert.equal(calls, 1, 'not again within SOFT_RETRY_MS');
    clock += hs.SOFT_RETRY_MS + 1;
    await hs.tick(st, d);
    assert.equal(calls, 2, 'again after SOFT_RETRY_MS');
    // The clock set back a day after a throw: the wait is dropped, not held for the day.
    clock += 1; await hs.tick(st, d);   // inside the wait the last throw armed: no call
    assert.equal(calls, 2);
    clock -= 24 * 60 * 60 * 1000;
    await hs.tick(st, d);
    assert.equal(calls, 3, 'a clock set back does not hold the wait');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('kosmos#8738: a part this computer gave up on is ended on Kosmos+ once; no answer is asked again, a refusal is not', async () => {
  const w = world();
  try {
    let clock = 0;
    const parts = [part({ id: 'hgive' }, 0)];
    let doneAnswer = null;   // null: no answer at all
    const dones = [];
    const d = depsFor(w, { org: () => 'org1', now: () => clock,
      macRequest: async (m, route, body) => {
        if (route === hs.MINE_ROUTE) return { ok: true, data: { handovers: parts } };
        if (route === '/v1/mac/org/handover/done') { dones.push(body); if (!doneAnswer) throw new Error('offline'); return doneAnswer; }
        return { ok: false };
      },
      takeSnapshot: async () => ({ ok: false, final: true, because: 'refused for good' }) });
    const st = hs.newSendState();
    await hs.tick(st, d);                    // the pack fails for good
    assert.equal(dones.length, 0, 'the stop waits for the next tick');
    await hs.tick(st, d);                    // no answer: asked again next tick
    assert.deepEqual(dones, [{ id: 'hgive', ok: false }]);
    doneAnswer = { ok: true, data: { ok: true, state: 'failed' } };
    await hs.tick(st, d);
    assert.equal(dones.length, 2);
    await hs.tick(st, d);
    assert.equal(dones.length, 2, 'ended once: not sent again');
    // A restart reads it back: still not sent again.
    const st2 = hs.newSendState();
    await hs.tick(st2, d);
    assert.equal(dones.length, 2, 'a restart sent the stop again');
    // What is asked again, and what counts as an answer (review 1: a status regex took a rate limit as final).
    const arms = [
      ['a 503', { ok: false, because: 'Kosmos+ refused (HTTP 503 on /v1/mac/org/handover/done)' }, 'again'],
      ['Kosmos+ unreachable', { ok: false, because: 'Kosmos+ unreachable for 30 s' }, 'again'],
      ['a rate limit (429)', { ok: false, because: 'Kosmos+ refused (HTTP 429 on /v1/mac/org/handover/done, code rate_limited)' }, 'again'],
      ['an older Kosmos+ without the step (not_yours)', { ok: false, because: 'Kosmos+ refused (HTTP 404 on /v1/mac/org/handover/done, code handover_not_yours)' }, 'again'],
      ['already past packing (wrong_state)', { ok: false, because: 'Kosmos+ refused (HTTP 409 on /v1/mac/org/handover/done, code handover_wrong_state)' }, 'once'],
      ['a structured refusal code, no text', { ok: false, because: 'refused', refusal: { status: 409, code: 'handover_wrong_state' } }, 'once'],
    ];
    for (const [label, answer, want] of arms) {
      const id = 'h' + label.replace(/[^a-z0-9]/gi, '').slice(0, 20);
      const ps = [part({ id }, 0)];
      const sent = [];
      const dd = Object.assign({}, d, { root: path.join(w.base, 'data-' + id), macRequest: async (m, route, body) => {
        if (route === hs.MINE_ROUTE) return { ok: true, data: { handovers: ps } };
        if (route === '/v1/mac/org/handover/done') { sent.push(body); return answer; }
        return { ok: false };
      } });
      const s3 = hs.newSendState();
      for (let k = 0; k < 4; k += 1) await hs.tick(s3, dd);   // final, then three stop attempts
      assert.equal(sent.length, want === 'once' ? 1 : 3, `${label}: sent ${sent.length} times`);
    }
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('kosmos#8764: the successor and the agents come from escrowd\'s record, and the record must be for this computer', async () => {
  const w = world();
  try {
    const t = Math.floor(Date.now() / 1000);
    // CONTROL: the honest part packs, so each refusal below is the record's.
    assert.equal((await hs.packInput(part(), 'org1', depsFor(w))).ok, true);
    // THE CARD'S ATTACK: Kosmos+ names ANOTHER enrolled colleague as the successor and relays that colleague's own real
    // signature, key and escrowd history. Every #8733 check passes for them; the record still names m-succ.
    const colleague = crypto.generateKeyPairSync('ed25519');
    const swapped = (p) => ({ seal_member: 'm-colleague', seal_sig: seal.signSeal(p.id, p.seal_pub, colleague.privateKey),
      seal_signer: seal.keyHex(colleague.publicKey), seal_history: signedHistory('org1', 'm-colleague', colleague.publicKey, t) });
    {
      const p = part();
      // Before #8764 this was enough: checkSeal on its own accepts the colleague (the premise of the attack).
      const x = swapped(p);
      assert.equal(seal.checkSeal({ org: 'org1', member: 'm-colleague', id: p.id, sealPub: p.seal_pub, sig: x.seal_sig, signer: x.seal_signer, history: x.seal_history, now: t }).ok, true);
      const r = await hs.packInput(Object.assign(p, x), 'org1', depsFor(w));
      assert.equal(r.ok, false);
      assert.equal(r.final, true);
      assert.equal(r.input, undefined, 'nothing packed');
      assert.match(r.because, /names a different member/);
    }
    const other = crypto.generateKeyPairSync('ed25519');
    const forged = (p) => { const r = signedRecord(p, t, { to: 'm-colleague' }); r.signature = crypto.sign(null, seal.encodeRecord(r), other.privateKey).toString('base64url'); return r; };
    const finals = [
      ['this computer retired from the leaving member', () => ({ own_history: (() => { const entries = [{ kind: 'enrol', key: seal.keyHex(LEAVER.publicKey), at: 0, backfill: false }, { kind: 'revoke', key: seal.keyHex(LEAVER.publicKey), at: 1 }]; return { org: 'org1', member: 'm-leave', entries, issuedAt: t, signature: crypto.sign(null, dkh.encodeHead('org1', 'm-leave', entries, t), ESCROWD.privateKey).toString('base64url') }; })() }), /no longer the leaving member's/],
      ['a record not signed by escrowd', (p) => ({ record: forged(p) }), /signature on the hand-over record did not check/],
      ['a record for another hand-over', (p) => ({ record: signedRecord(p, t, { id: 'ho-other' }) }), /for a different hand-over/],
      ['a record for another company', (p) => ({ record: signedRecord(p, t, { org: 'org2' }) }), /for a different hand-over/],
      ['more agents than the admin approved', (p) => ({ agents: ['Ledger', 'Payroll'], record: signedRecord(p, t) }), /not the ones your company's admin approved/],
      ['a record over a month old', (p) => ({ record: signedRecord(p, t - seal.RECORD_MAX_AGE_SECS - 1) }), /too old/],
      ['a record that is not one', () => ({ record: { org: 'org1' } }), /not in the form escrowd signs/],
    ];
    for (const [why, patch, re] of finals) {
      const p = part();
      const r = await hs.packInput(Object.assign(p, patch(p)), 'org1', depsFor(w));
      assert.equal(r.ok, false, why);
      assert.equal(r.final, true, why);
      assert.equal(r.input, undefined, `${why}: nothing to pack`);
      assert.match(r.because, re, why);
    }
    const waits = [
      ['no record yet (no admin has signed the start)', () => ({ record: null }), /not been signed by one of your company's admins/],
      ['a record from a colleague, not this computer\'s member', (p) => ({ record: signedRecord(p, t, { from: 'm-colleague' }),
        own_history: signedHistory('org1', 'm-colleague', colleague.publicKey, t) }), /not enrolled as/],
      ['escrowd could not give this computer\'s own history', () => ({ own_history: null }), /could not get its device keys/],
    ];
    for (const [why, patch, re] of waits) {
      const p = part();
      const r = await hs.packInput(Object.assign(p, patch(p)), 'org1', depsFor(w));
      assert.equal(r.ok, false, why);
      assert.equal(r.retryLater, true, why);
      assert.equal(r.final, undefined, why);
      assert.match(r.because, re, why);
    }
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('kosmos#8738: a manifest whose grant was answered but whose upload failed is kept and sent again, the same bytes', async () => {
  const w = world();
  try {
    let clock = 1000;
    const p0 = part({ id: 'hkeep' }, 0);
    let rowsNow = [p0];
    const sealed = Buffer.alloc(5000, 7);
    const chunks = [{ key: 'handover/org1/hkeep/c1', lockedUntilMs: null }];
    const sends = [];
    let sendAnswer = { ok: false, because: 'S3 did not answer' };
    const d = depsFor(w, { org: () => 'org1', now: () => clock, macRequest: async () => ({ ok: true, data: { handovers: rowsNow } }),
      takeSnapshot: async () => ({ ok: false, grantSpent: true, because: 'the manifest could not be uploaded: no answer', resend: { bytes: sealed, bucket: 'b.s3.us-east-2.amazonaws.com/', chunks } }),
      uploadManifest: async (deps, bytes, o) => { sends.push({ bytes: Buffer.from(bytes), o, mac: typeof deps.macRequest }); return sendAnswer; } });
    const st = hs.newSendState();
    await hs.tick(st, d);
    assert.equal(hs.notice(st).stopped, undefined, 'not final: the manifest is kept');
    const dir = path.join(w.base, 'data', 'handover');
    assert.ok(fs.readFileSync(path.join(dir, 'send-hkeep.manifest')).equals(sealed));
    // The coordinator moved the record to packed: the first send is at the next tick (the receiver's hour is running).
    rowsNow = [Object.assign({}, p0, { state: 'packed' })];
    await hs.tick(st, d);
    assert.equal(sends.length, 1);
    // That one failed: the next waits SOFT_RETRY_MS.
    await hs.tick(st, d);
    assert.equal(sends.length, 1, 'waits SOFT_RETRY_MS');
    clock += hs.SOFT_RETRY_MS + 1;
    await hs.tick(st, d);
    assert.equal(sends.length, 2);
    assert.ok(sends[0].bytes.equals(sealed), 'the same sealed bytes, so the same hash');
    assert.deepEqual(sends[0].o, { bucket: 'b.s3.us-east-2.amazonaws.com/', chunks, handover: { id: 'hkeep', prefix: 'handover/org1/hkeep/' } });
    assert.equal(sends[0].mac, 'function');
    clock += hs.SOFT_RETRY_MS + 1;
    sendAnswer = { ok: true, key: 'handover/org1/hkeep/manifest' };
    const r = await hs.tick(st, d);
    assert.equal(r.ok, true);
    assert.equal(sends.length, 3);
    assert.deepEqual(fs.readdirSync(dir).filter((n) => /hkeep/.test(n)), [], 'nothing kept once sent');
    clock += hs.SOFT_RETRY_MS + 1;
    await hs.tick(st, d);
    assert.equal(sends.length, 3, 'sent once');
    // CONTROL: the same failure without `resend` keeps nothing and never sends a manifest on its own.
    const w2 = world();
    try {
      let rows2 = [part({ id: 'hnone' }, 0)];
      let sent2 = 0;
      const d2 = depsFor(w2, { org: () => 'org1', now: () => clock, macRequest: async () => ({ ok: true, data: { handovers: rows2 } }),
        takeSnapshot: async () => ({ ok: false, grantSpent: true, because: 'the manifest could not be uploaded: no answer' }),
        uploadManifest: async () => { sent2++; return { ok: true }; } });
      const s2 = hs.newSendState();
      await hs.tick(s2, d2);
      rows2 = [Object.assign({}, rows2[0], { state: 'packed' })];
      clock += hs.RETRY_MS + 1;
      await hs.tick(s2, d2);
      assert.equal(sent2, 0);
      assert.equal(fs.existsSync(path.join(w2.base, 'data', 'handover', 'send-hnone.manifest')), false);
    } finally { fs.rmSync(w2.base, { recursive: true, force: true }); }
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('kosmos#8738: a kept manifest is sent at most MAX_RESEND times, never for another part, and a final refusal ends it', async () => {
  const w = world();
  try {
    let clock = 1000;
    const p0 = part({ id: 'hgive' }, 0);
    let rowsNow = [p0];
    let sends = 0;
    let answer = { ok: false, because: 'S3 did not answer' };
    const d = depsFor(w, { org: () => 'org1', now: () => clock, macRequest: async () => ({ ok: true, data: { handovers: rowsNow } }),
      takeSnapshot: async () => ({ ok: false, grantSpent: true, because: 'no answer', resend: { bytes: Buffer.alloc(5000, 1), bucket: 'b/', chunks: [{ key: 'handover/org1/hgive/c1', lockedUntilMs: null }] } }),
      uploadManifest: async () => { sends++; return answer; } });
    const st = hs.newSendState();
    await hs.tick(st, d);
    rowsNow = [Object.assign({}, p0, { state: 'packed' })];
    for (let i = 0; i < hs.MAX_RESEND + 2; i++) { clock += hs.SOFT_RETRY_MS + 1; await hs.tick(st, d); }
    assert.equal(sends, hs.MAX_RESEND);
    assert.match(hs.notice(st).stopped, /last part of the pack could not be sent/);
    assert.equal(fs.existsSync(path.join(w.base, 'data', 'handover', 'send-hgive.manifest')), false, 'dropped once given up');

    // A refusal no retry can change ends it at once.
    const w2 = world();
    try {
      const q = part({ id: 'hshut' }, 0);
      let r2 = [q];
      let n2 = 0;
      const d2 = Object.assign({}, depsFor(w2), { org: () => 'org1', now: () => clock, macRequest: async () => ({ ok: true, data: { handovers: r2 } }),
        takeSnapshot: d.takeSnapshot, uploadManifest: async () => { n2++; return { ok: false, because: 'Kosmos+ refused (HTTP 409 on /v1/mac/org/handover/manifest, code handover_wrong_state)', code: 'handover_wrong_state', status: 409 }; } });
      const s2 = hs.newSendState();
      await hs.tick(s2, d2);
      r2 = [Object.assign({}, q, { state: 'packed' })];
      for (let i = 0; i < 3; i++) { clock += hs.SOFT_RETRY_MS + 1; await hs.tick(s2, d2); }
      assert.equal(n2, 1);
      assert.match(hs.notice(s2).stopped, /last part of the pack could not be sent/);
    } finally { fs.rmSync(w2.base, { recursive: true, force: true }); }

    // A part under the same id with another key (or other agents) never gets the kept manifest.
    const w3 = world();
    try {
      const q = part({ id: 'hother' }, 0);
      let r3 = [q];
      let n3 = 0;
      const d3 = Object.assign({}, depsFor(w3), { org: () => 'org1', now: () => clock, macRequest: async () => ({ ok: true, data: { handovers: r3 } }),
        takeSnapshot: d.takeSnapshot, uploadManifest: async () => { n3++; return { ok: true }; } });
      const s3 = hs.newSendState();
      await hs.tick(s3, d3);
      r3 = [Object.assign({}, q, { state: 'packed', seal_pub: sealPub() })];
      clock += hs.SOFT_RETRY_MS + 1;
      await hs.tick(s3, d3);
      assert.equal(n3, 0);
      assert.equal(fs.existsSync(path.join(w3.base, 'data', 'handover', 'send-hother.manifest')), false, 'dropped');
      // CONTROL: the same key is sent.
      const w4 = world();
      try {
        const q4 = part({ id: 'hsame' }, 0);
        let r4 = [q4];
        let n4 = 0;
        const d4 = Object.assign({}, depsFor(w4), { org: () => 'org1', now: () => clock, macRequest: async () => ({ ok: true, data: { handovers: r4 } }),
          takeSnapshot: d.takeSnapshot, uploadManifest: async () => { n4++; return { ok: true }; } });
        const s4 = hs.newSendState();
        await hs.tick(s4, d4);
        r4 = [Object.assign({}, q4, { state: 'packed' })];
        clock += hs.SOFT_RETRY_MS + 1;
        await hs.tick(s4, d4);
        assert.equal(n4, 1);
      } finally { fs.rmSync(w4.base, { recursive: true, force: true }); }
    } finally { fs.rmSync(w3.base, { recursive: true, force: true }); }
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('kosmos#8738: a kept manifest survives a restart, and the sweep removes it with its decision file', async () => {
  const w = world();
  try {
    let clock = 1000;
    const p0 = part({ id: 'hboot' }, 0);
    let rowsNow = [p0];
    let sends = 0;
    const d = depsFor(w, { org: () => 'org1', now: () => clock, macRequest: async () => ({ ok: true, data: { handovers: rowsNow } }),
      takeSnapshot: async () => ({ ok: false, grantSpent: true, because: 'no answer', resend: { bytes: Buffer.alloc(5000, 2), bucket: 'b/', chunks: [{ key: 'handover/org1/hboot/c1', lockedUntilMs: null }] } }),
      uploadManifest: async () => { sends++; return { ok: true }; } });
    await hs.tick(hs.newSendState(), d);
    rowsNow = [Object.assign({}, p0, { state: 'packed' })];
    await hs.tick(hs.newSendState(), d);   // a new state: the board restarted, so no wait is remembered
    assert.equal(sends, 1, 'a restart sends the kept manifest');
    const dir = path.join(w.base, 'data', 'handover');
    for (const n of ['send-hx.json', 'send-hx.manifest', 'send-hx.resend.json', 'send-hx.index.json', 'send-hy.manifest', 'send-hy.index.json']) fs.writeFileSync(path.join(dir, n), 'x');
    const old = new Date(Date.now() - 2 * 24 * 3600 * 1000);
    for (const n of ['send-hx.json', 'send-hx.manifest', 'send-hx.resend.json', 'send-hx.index.json', 'send-hy.index.json']) fs.utimesSync(path.join(dir, n), old, old);
    hs.sweepSends(new Set(['hy']), Date.now(), path.join(w.base, 'data'));
    // kosmos#8738: a pack index (it holds a naming key) goes with its hand-over; a still-open one's stays.
    assert.deepEqual(fs.readdirSync(dir).filter((n) => /hx|hy/.test(n)).sort(), ['send-hy.index.json', 'send-hy.manifest']);
    // And past KEPT_MAX_MS even an open one's index goes, while a younger one stays.
    const week = new Date(Date.now() - hs.KEPT_MAX_MS - 1000);
    fs.utimesSync(path.join(dir, 'send-hy.index.json'), week, week);
    fs.writeFileSync(path.join(dir, 'send-hz.index.json'), 'x');
    hs.sweepKept(Date.now(), path.join(w.base, 'data'));
    assert.deepEqual(fs.readdirSync(dir).filter((n) => /\.index\.json$/.test(n)).sort(), ['send-hz.index.json']);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('kosmos#8738 review 1: sent while the successor is receiving; a 412 means it landed; a give-up survives a restart; no bucket keeps nothing', async () => {
  const take = (id, bucket) => async () => ({ ok: false, grantSpent: true, because: 'no answer', resend: { bytes: Buffer.alloc(5000, 3), bucket, chunks: [{ key: `handover/org1/${id}/c1`, lockedUntilMs: null }] } });
  const run = async (id, { bucket = 'b/', answer, state: later = 'receiving', ticks = 1 } = {}) => {
    const w = world();
    let clock = 1000;
    const p0 = part({ id }, 0);
    let rowsNow = [p0];
    let sends = 0;
    const d = depsFor(w, { org: () => 'org1', now: () => clock, macRequest: async () => ({ ok: true, data: { handovers: rowsNow } }),
      takeSnapshot: take(id, bucket), uploadManifest: async () => { sends++; return answer; } });
    const st = hs.newSendState();
    await hs.tick(st, d);
    rowsNow = [Object.assign({}, p0, { state: later })];
    for (let i = 0; i < ticks; i++) { await hs.tick(st, d); clock += hs.SOFT_RETRY_MS + 1; }
    return { w, st, d, sends, dir: path.join(w.base, 'data', 'handover'), rows: () => rowsNow };
  };
  // Receiving (the successor already looked): sent, and done.
  let x = await run('hrecv', { answer: { ok: true } });
  try { assert.equal(x.sends, 1); assert.equal(x.st.packed.has('hrecv'), true); } finally { fs.rmSync(x.w.base, { recursive: true, force: true }); }
  // CONTROL: a part in another state (done or failed parts are not listed; `packing` goes to a new try) is not sent to.
  x = await run('hpk', { answer: { ok: true }, state: 'requested' });
  try { assert.equal(x.sends, 0); } finally { fs.rmSync(x.w.base, { recursive: true, force: true }); }
  // A 412 on the manifest key: the earlier upload landed. CONTROL: a 403 is a failed send.
  x = await run('h412', { answer: { ok: false, grantSpent: true, httpStatus: 412, because: 'the bucket refused the manifest (HTTP 412)' } });
  try { assert.equal(x.sends, 1); assert.equal(x.st.packed.has('h412'), true); assert.equal(fs.existsSync(path.join(x.dir, 'send-h412.manifest')), false); } finally { fs.rmSync(x.w.base, { recursive: true, force: true }); }
  x = await run('h403', { answer: { ok: false, grantSpent: true, httpStatus: 403, because: 'the bucket refused the manifest (HTTP 403)' } });
  try { assert.equal(x.st.packed.has('h403'), false); assert.equal(fs.existsSync(path.join(x.dir, 'send-h403.manifest')), true); } finally { fs.rmSync(x.w.base, { recursive: true, force: true }); }
  // Given up after MAX_RESEND, then the board restarts: the notice still says why.
  x = await run('hgone', { answer: { ok: false, because: 'S3 did not answer' }, ticks: hs.MAX_RESEND + 1 });
  try {
    assert.equal(x.sends, hs.MAX_RESEND);
    const fresh = hs.newSendState();
    await hs.tick(fresh, x.d);
    assert.match(hs.notice(fresh).stopped, /last part of the pack could not be sent/);
  } finally { fs.rmSync(x.w.base, { recursive: true, force: true }); }
  // A resend with no bucket (the coordinator moved the store) keeps nothing, and the try fails as any other would.
  x = await run('hnob', { bucket: null, answer: { ok: true } });
  try { assert.equal(x.sends, 0); assert.equal(fs.existsSync(path.join(x.dir, 'send-hnob.manifest')), false); } finally { fs.rmSync(x.w.base, { recursive: true, force: true }); }
});

test('kosmos#8738 review 2: a restart waits out the rest of SOFT_RETRY_MS before the next send', async () => {
  const w = world();
  try {
    let clock = 1000;
    const p0 = part({ id: 'hspace' }, 0);
    let rowsNow = [p0];
    let sends = 0;
    const d = depsFor(w, { org: () => 'org1', now: () => clock, macRequest: async () => ({ ok: true, data: { handovers: rowsNow } }),
      takeSnapshot: async () => ({ ok: false, grantSpent: true, because: 'no answer', resend: { bytes: Buffer.alloc(5000, 4), bucket: 'b/', chunks: [{ key: 'handover/org1/hspace/c1', lockedUntilMs: null }] } }),
      uploadManifest: async () => { sends++; return { ok: false, because: 'S3 did not answer' }; } });
    await hs.tick(hs.newSendState(), d);
    rowsNow = [Object.assign({}, p0, { state: 'packed' })];
    await hs.tick(hs.newSendState(), d);
    assert.equal(sends, 1);
    clock += 60 * 1000;
    await hs.tick(hs.newSendState(), d);   // restarted a minute later
    assert.equal(sends, 1, 'a restart did not spend a send');
    clock += hs.SOFT_RETRY_MS;
    await hs.tick(hs.newSendState(), d);
    assert.equal(sends, 2, 'sent once the wait is over');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('kosmos#8738 review 4: a lost grant answer keeps the manifest but waits and counts; a new try drops a kept one', async () => {
  const w = world();
  try {
    let clock = 1000;
    const p0 = part({ id: 'hlost' }, 0);
    let takes = 0;
    let answer = { ok: false, retryLater: true, because: 'the manifest could not be uploaded: Kosmos+ did not answer', resend: { bytes: Buffer.alloc(5000, 5), bucket: 'b/', chunks: [{ key: 'handover/org1/hlost/c1', lockedUntilMs: null }] } };
    const d = depsFor(w, { org: () => 'org1', now: () => clock, macRequest: async () => ({ ok: true, data: { handovers: [p0] } }),
      takeSnapshot: async () => { takes++; return answer; }, uploadManifest: async () => assert.fail('nothing is sent while packing') });
    const st = hs.newSendState();
    await hs.tick(st, d);
    const kept = path.join(w.base, 'data', 'handover', 'send-hlost.manifest');
    assert.equal(fs.existsSync(kept), true, 'kept: it may be packed now');
    await hs.tick(st, d);
    assert.equal(takes, 1, 'waits SOFT_RETRY_MS, as any retryLater');
    // CONTROL for the wait: after it, a new try runs, and it drops the kept manifest first (a new try, a new manifest).
    clock += hs.SOFT_RETRY_MS + 1;
    answer = { ok: false, because: 'a chunk could not be read' };
    await hs.tick(st, d);
    assert.equal(takes, 2);
    assert.equal(fs.existsSync(kept), false, 'a kept manifest from an earlier try is dropped');
    // And a run of lost answers ends at MAX_SOFT, as before.
    answer = { ok: false, retryLater: true, because: 'no answer', resend: { bytes: Buffer.alloc(5000, 5), bucket: 'b/', chunks: [{ key: 'handover/org1/hlost/c1', lockedUntilMs: null }] } };
    for (let i = 0; i < hs.MAX_SOFT + 4; i++) { clock += hs.SOFT_RETRY_MS + 1; await hs.tick(st, d); }
    assert.match(hs.notice(st).stopped || '', /kept asking this computer to wait/, JSON.stringify({ takes, failed: [...st.failed], soft: [...st.soft], tie: [...st.tieSoft], att: [...st.attempts] }));
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('kosmos#8738 review 4: a kept manifest is never sent under another company', async () => {
  const w = world();
  try {
    let clock = 1000;
    let org = 'org1';
    const p0 = part({ id: 'horg' }, 0);
    let rowsNow = [p0];
    let sends = 0;
    const d = depsFor(w, { org: () => org, now: () => clock, macRequest: async () => ({ ok: true, data: { handovers: rowsNow } }),
      takeSnapshot: async () => ({ ok: false, grantSpent: true, because: 'no answer', resend: { bytes: Buffer.alloc(5000, 6), bucket: 'b/', chunks: [{ key: 'handover/org1/horg/c1', lockedUntilMs: null }] } }),
      uploadManifest: async () => { sends++; return { ok: true }; } });
    await hs.tick(hs.newSendState(), d);
    rowsNow = [Object.assign({}, p0, { state: 'packed' })];
    org = 'org2';
    await hs.tick(hs.newSendState(), d);
    assert.equal(sends, 0);
    assert.equal(fs.existsSync(path.join(w.base, 'data', 'handover', 'send-horg.manifest')), false);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('kosmos#8738 review 5: retryLater sends have the MAX_SOFT ceiling, not MAX_RESEND; an unsavable count gives up', async () => {
  const mk = async (id, answerFor, n, before) => {
    const w = world();
    let clock = 1000;
    const p0 = part({ id }, 0);
    let rowsNow = [p0];
    let sends = 0;
    const d = depsFor(w, { org: () => 'org1', now: () => clock, macRequest: async () => ({ ok: true, data: { handovers: rowsNow } }),
      takeSnapshot: async () => ({ ok: false, grantSpent: true, because: 'no answer', resend: { bytes: Buffer.alloc(5000, 8), bucket: 'b/', chunks: [{ key: `handover/org1/${id}/c1`, lockedUntilMs: null }] } }),
      uploadManifest: async () => { sends++; return answerFor(sends); } });
    const st = hs.newSendState();
    await hs.tick(st, d);
    rowsNow = [Object.assign({}, p0, { state: 'receiving' })];
    if (before) before(w);
    for (let i = 0; i < n; i++) { await hs.tick(st, d); clock += hs.SOFT_RETRY_MS + 1; }
    return { w, st, sends: () => sends };
  };
  // Network refusals (retryLater): past MAX_RESEND, ending at MAX_SOFT in a row.
  let x = await mk('hnet', () => ({ ok: false, retryLater: true, because: 'S3 could not be reached' }), hs.MAX_SOFT + 3);
  try { assert.equal(x.sends(), hs.MAX_SOFT); assert.match(hs.notice(x.st).stopped, /last part of the pack could not be sent/); } finally { fs.rmSync(x.w.base, { recursive: true, force: true }); }
  // CONTROL: plain failures end at MAX_RESEND.
  x = await mk('hplain', () => ({ ok: false, because: 'S3 did not answer' }), hs.MAX_RESEND + 3);
  try { assert.equal(x.sends(), hs.MAX_RESEND); } finally { fs.rmSync(x.w.base, { recursive: true, force: true }); }
  // A count that cannot be written: given up after that send, never sent without a ceiling.
  if (process.getuid && process.getuid() !== 0) {
    x = await mk('hro', () => ({ ok: false, because: 'S3 did not answer' }), 4, (w) => fs.chmodSync(path.join(w.base, 'data', 'handover'), 0o500));
    try { assert.equal(x.sends(), 1); assert.match(hs.notice(x.st).stopped, /last part of the pack could not be sent/); }
    finally { fs.chmodSync(path.join(x.w.base, 'data', 'handover'), 0o700); fs.rmSync(x.w.base, { recursive: true, force: true }); }
  }
});

test('kosmos#8738 review 5: with no company readable, only a kept manifest a week old goes; decision files stay', async () => {
  const w = world();
  try {
    const dir = path.join(w.base, 'data', 'handover');
    fs.mkdirSync(dir, { recursive: true });
    const names = ['send-hwk.json', 'send-hwk.manifest', 'send-hwk.resend.json', 'send-hday.manifest', 'send-hday.resend.json'];
    for (const n of names) fs.writeFileSync(path.join(dir, n), 'x');
    const at = (ms) => new Date(Date.now() - ms);
    for (const n of names.slice(0, 3)) fs.utimesSync(path.join(dir, n), at(hs.KEPT_MAX_MS + 1000), at(hs.KEPT_MAX_MS + 1000));
    for (const n of names.slice(3)) fs.utimesSync(path.join(dir, n), at(2 * 24 * 3600 * 1000), at(2 * 24 * 3600 * 1000));
    await hs.tick(hs.newSendState(), depsFor(w, { org: () => null, now: () => Date.now(), macRequest: async () => assert.fail('nothing asked') }));
    assert.deepEqual(fs.readdirSync(dir).sort(), ['send-hday.manifest', 'send-hday.resend.json', 'send-hwk.json']);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('kosmos#8738 review 6: an unreadable kept manifest counts as a failed send; a recorded give-up is never sent again', async () => {
  const w = world();
  try {
    let clock = 1000;
    const p0 = part({ id: 'hio' }, 0);
    let rowsNow = [p0];
    let sends = 0;
    const d = depsFor(w, { org: () => 'org1', now: () => clock, macRequest: async () => ({ ok: true, data: { handovers: rowsNow } }),
      takeSnapshot: async () => ({ ok: false, grantSpent: true, because: 'no answer', resend: { bytes: Buffer.alloc(5000, 9), bucket: 'b/', chunks: [{ key: 'handover/org1/hio/c1', lockedUntilMs: null }] } }),
      uploadManifest: async () => { sends++; return { ok: false, because: 'S3 did not answer' }; } });
    const st = hs.newSendState();
    await hs.tick(st, d);
    rowsNow = [Object.assign({}, p0, { state: 'packed' })];
    const dir = path.join(w.base, 'data', 'handover');
    const m = path.join(dir, 'send-hio.manifest');
    const saved = fs.readFileSync(m);
    fs.rmSync(m); fs.mkdirSync(m);   // there, but unreadable as a file (EISDIR)
    await hs.tick(st, d);
    assert.equal(sends, 0);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'send-hio.resend.json'), 'utf8')).tries, 1, 'counted, and kept');
    fs.rmSync(m, { recursive: true }); fs.writeFileSync(m, saved);
    clock += hs.SOFT_RETRY_MS + 1;
    await hs.tick(st, d);
    assert.equal(sends, 1, 'readable again: sent');
    // CONTROL: a file that is gone drops the record, and nothing is counted or sent.
    fs.rmSync(m);
    clock += hs.SOFT_RETRY_MS + 1;
    await hs.tick(st, d);
    assert.equal(sends, 1);
    assert.equal(fs.existsSync(path.join(dir, 'send-hio.resend.json')), false);
    // A give-up on record (its files left behind): after a restart, not sent again.
    fs.writeFileSync(m, saved);
    fs.writeFileSync(path.join(dir, 'send-hio.resend.json'), JSON.stringify({ key: `${p0.seal_pub}|Ledger`, org: 'org1', bucket: 'b/', chunks: [{ key: 'handover/org1/hio/c1', lockedUntilMs: null }], tries: 2 }));
    fs.writeFileSync(path.join(dir, 'send-hio.json'), JSON.stringify({ key: `${p0.seal_pub}|Ledger`, final: 'the last part of the pack could not be sent; your company can cancel this hand-over and start a new one', stopped: true, resendFinal: true }));
    const fresh = hs.newSendState();
    clock += hs.SOFT_RETRY_MS + 1;
    await hs.tick(fresh, d);
    assert.equal(sends, 1);
    assert.match(hs.notice(fresh).stopped, /last part of the pack could not be sent/);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('kosmos#8738 review 7: a gateway 5xx keeps the manifest and sends it within SOFT_RETRY_MS; a pack final does not stop it', async () => {
  const w = world();
  try {
    let clock = 1000;
    const p0 = part({ id: 'h5xx' }, 0);
    let rowsNow = [p0];
    let sends = 0;
    // A 504 lost answer: no retryLater, so the pack's own wait would be RETRY_MS (an hour).
    const d = depsFor(w, { org: () => 'org1', now: () => clock, macRequest: async () => ({ ok: true, data: { handovers: rowsNow } }),
      takeSnapshot: async () => ({ ok: false, because: 'the manifest could not be uploaded: Kosmos+ refused (HTTP 504 on /v1/mac/org/handover/manifest)', resend: { bytes: Buffer.alloc(5000, 10), bucket: 'b/', chunks: [{ key: 'handover/org1/h5xx/c1', lockedUntilMs: null }] } }),
      uploadManifest: async () => { sends++; return { ok: true }; } });
    const st = hs.newSendState();
    await hs.tick(st, d);
    rowsNow = [Object.assign({}, p0, { state: 'packed' })];
    clock += hs.SOFT_RETRY_MS + 1;
    await hs.tick(st, d);
    assert.equal(sends, 1, 'sent at SOFT_RETRY_MS, not after RETRY_MS');
    // A pack final on the same try (its last attempt) does not stop the kept manifest.
    const w2 = world();
    try {
      let rows2 = [part({ id: 'hlast' }, 0)];
      let n2 = 0;
      const d2 = depsFor(w2, { org: () => 'org1', now: () => clock, macRequest: async () => ({ ok: true, data: { handovers: rows2 } }),
        takeSnapshot: async () => ({ ok: false, final: true, because: 'refused for good', resend: { bytes: Buffer.alloc(5000, 11), bucket: 'b/', chunks: [{ key: 'handover/org1/hlast/c1', lockedUntilMs: null }] } }),
        uploadManifest: async () => { n2++; return { ok: true }; } });
      const s2 = hs.newSendState();
      await hs.tick(s2, d2);
      rows2 = [Object.assign({}, rows2[0], { state: 'packed' })];
      clock += hs.SOFT_RETRY_MS + 1;
      await hs.tick(s2, d2);
      assert.equal(n2, 1, 'the kept manifest is still sent');
    } finally { fs.rmSync(w2.base, { recursive: true, force: true }); }
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('kosmos#8738: the final-or-retry decision reads the snapshot\'s refusal code, never the wording of its sentence', async () => {
  const w = world();
  try {
    const parts = [part({ id: 'hcode' }, 0)];
    const via = (answer, root) => depsFor(w, { org: () => 'org1', now: () => 0, root: path.join(w.base, root),
      macRequest: async () => ({ ok: true, data: { handovers: parts } }), takeSnapshot: async () => answer });
    // The code alone, in a sentence that names no code: final.
    const s1 = hs.newSendState();
    await hs.tick(s1, via({ ok: false, because: 'the agents could not be packed', code: 'handover_too_big', status: 413 }, 'd1'));
    assert.equal(hs.notice(s1).stopped, 'the agents are larger than one hand-over can carry');
    // A sentence that names a final code, with no code on the result: an ordinary counted try, not final.
    const s2 = hs.newSendState();
    await hs.tick(s2, via({ ok: false, because: 'Kosmos+ refused (HTTP 413 on /v1/mac/org/handover/grant, code handover_too_big)' }, 'd2'));
    assert.equal(hs.notice(s2).stopped, undefined);
    assert.equal(s2.attempts.get('hcode'), 1);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});
