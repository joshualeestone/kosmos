'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

// ⚠️ SANDBOX FIRST, BEFORE ANY REQUIRE, and all four roots. store.js resolves
// its root at module load, and `test-support/fleet` pulls in engine/status,
// which resolves the workers root once at require time too. Same rule and same
// reason as fixture-discipline.test.js states at its own top.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-sendertoken-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');

const test = require('node:test');
const assert = require('node:assert/strict');
const fleet = require('../test-support/fleet');
const sendertoken = require('./sendertoken');
/* kosmos#8378: the mode arms read POSIX file modes, which Windows does not keep (every file there reads 0666).
   Arms that are only about the mode are skipped there; arms that also check a flow guard just their mode lines. */
const NO_POSIX_MODES = require('../test-support/skip-on-win32').skipOnWin32('it checks POSIX file modes, which Windows does not keep');   // kosmos#8378

test.after(() => {
  fleet.restore();
  /* maxRetries: the #1782 lock creates and removes lock/aside directories rapidly,
     and macOS `rmSync` recursive can race on a directory whose entries are churning.
     Retrying clears it. */
  fs.rmSync(SANDBOX, { recursive: true, force: true, maxRetries: 5 });
});

/**
 * ⚠️ THE ROWS COME FROM `test-support/fleet`, NEVER FROM A LITERAL. A
 * hand-written roster row can carry fields `paneRoster()` never emits, which is
 * how a display name and a needs-you count once shipped dead. The first version
 * of this file hand-built its rows and turned main red on the
 * fixture-discipline gate (#570); this is that corrected.
 *
 * ⚠️ AND AN HONEST NOTE ABOUT WHAT THAT COSTS HERE. These tests are about an
 * agent with NO pane, but `fleet` arranges agents AS PANES, because that is
 * what the board can currently contain. So the pane-less half these tests
 * really pin is that **no `from_pane` is passed and none is consulted**: the
 * sender is resolved from the token alone. The row still originates from a pane
 * fixture, because the fixture cannot express an agent without one.
 *
 * ⭐ That limitation is not a gap in the harness, it is #570's membership half
 * showing up in the test suite: `status.snapshot` builds the fleet by mapping
 * over `tmux list-panes`, so nothing in this repo can yet arrange an agent that
 * has no pane. When that lands, these rows should come from it.
 */

test('an agent resolves by the token it was handed at launch, with no pane id anywhere', () => {
  const board = fleet.install([fleet.agent('renet-windows', { state: 'idle' })]);
  try {
    const minted = sendertoken.mint('renet-windows');
    assert.equal(minted.ok, true);
    const who = sendertoken.resolve(minted.token, board.roster);
    assert.equal(who.ok, true);
    assert.equal(who.card.sessionName, 'renet-windows');
  } finally { board.restore(); }
});

test('#4738: a stranger session whose name cannot be keyed, ahead of the agent in the roster, does not break its token', () => {
  const board = fleet.install([fleet.agent('mara', { state: 'idle' }), fleet.stranger('!!')]);
  try {
    const minted = sendertoken.mint('mara');
    assert.equal(minted.ok, true);
    // The board sorts its roster, and "!!" sorts before letters: put it first as the board would.
    const roster = [...board.roster].sort((a, b) => (a.sessionName === '!!' ? -1 : b.sessionName === '!!' ? 1 : 0));
    assert.equal(roster[0].sessionName, '!!', 'CONTROL: the unkeyable row is really ahead of the agent');
    assert.throws(() => require('./store').safeKey('!!'), /invalid agent name/, 'CONTROL: the name really cannot be keyed');
    const who = sendertoken.resolve(minted.token, roster);
    assert.equal(who.ok, true, 'the agent\'s token failed because of a stranger\'s session name: ' + JSON.stringify(who));
    assert.equal(who.card.sessionName, 'mara');
  } finally { board.restore(); }
});

/* #4792: a token minted before names were kept: the file as #4763's era wrote it, no `name` on any entry. */
function legacyTokens(key, n) {
  const fs = require('node:fs');
  const crypto = require('node:crypto');
  const tokens = [];
  for (let i = 0; i < n; i += 1) tokens.push({ token: crypto.randomBytes(32).toString('hex'), instance: 'old' + i, mintedAt: '2026-09-01T00:00:00.000Z' });
  fs.mkdirSync(sendertoken.DIR, { recursive: true });
  fs.writeFileSync(path.join(sendertoken.DIR, key + '.json'), JSON.stringify({ tokens }), { mode: 0o600 });
  return tokens.map((t) => t.token);
}

test('#4792: two running agents whose names share a key (Mara / mara): each token resolves to its own agent', () => {
  const store = require('./store');
  assert.equal(store.safeKey('Mara'), store.safeKey('mara'), 'CONTROL: the two names really share a key');
  const board = fleet.install([fleet.agent('Mara', { state: 'idle' }), fleet.agent('mara', { state: 'idle' })]);
  try {
    const a = sendertoken.mint('Mara');
    const b = sendertoken.mint('mara');
    assert.equal(a.ok && b.ok, true);
    const ours = board.roster.filter((r) => r.isNamedOurs === true).map((r) => r.sessionName).sort();
    assert.deepEqual(ours, ['Mara', 'mara'], 'CONTROL: both are ours on the roster');
    for (const [t, own] of [[a.token, 'Mara'], [b.token, 'mara']]) {
      const who = sendertoken.resolve(t, board.roster);
      assert.equal(who.ok, true, `${own}'s token did not resolve: ` + JSON.stringify(who));
      assert.equal(who.card.sessionName, own, `${own}'s token resolved as another agent`);
      const byName = sendertoken.resolveName(t);
      assert.deepEqual([byName.ok, byName.key, byName.name, byName.twins], [true, 'mara', own, true],
        'resolveName must say whose token it is, and that the key alone no longer says');
    }
  } finally { board.restore(); }
});

test('#4792: with Mara stopped, Mara\'s token is refused, never resolved as running mara', () => {
  const a = sendertoken.mint('Mara');
  const b = sendertoken.mint('mara');
  const one = fleet.install([fleet.agent('mara', { state: 'idle' })]);
  try {
    const who = sendertoken.resolve(a.token, one.roster);
    assert.equal(who.ok, false, 'a stopped twin\'s token spoke as the running one: ' + JSON.stringify(who && who.card && who.card.sessionName));
    assert.match(who.because, /could not match that to one of your agents/, 'the refusal must read like a token we never issued');
    assert.equal(who[sendertoken.CLASH], true, 'unmarked, so the paneless fallback would admit it by key');
    // Control: the running agent's own token still resolves to it.
    const mine = sendertoken.resolve(b.token, one.roster);
    assert.equal(mine.ok, true, JSON.stringify(mine));
    assert.equal(mine.card.sessionName, 'mara');
  } finally { one.restore(); }
});

/* #4792: the REAL paneless row status.snapshot() lists for a key (session null, the key as its name), taken through the
   fleet harness rather than typed (fixture-discipline). The key needs a token and a live beat to be listed. */
function realPanelessRows(key) {
  require('./liveness').seen(key);
  const board = fleet.install([]);
  try {
    const rows = board.agents.filter((a) => a.paneless === true && a.sessionName === key);
    assert.equal(rows.length, 1, 'CONTROL: the board did not list a paneless row for ' + key);
    assert.equal(rows[0].session, null, 'CONTROL: a paneless row carries no session');
    return rows;
  } finally { board.restore(); }
}

test('#4792: a paneless row (listed by key) is matched by key only while one name holds tokens under it', () => {
  const remote = sendertoken.mint('Kip4792', { launcher: 'remote' });
  const paneless = realPanelessRows('kip4792');
  const alone = sendertoken.resolve(remote.token, paneless);
  assert.equal(alone.ok, true, 'a remote agent with a capitalised name lost its paneless row: ' + JSON.stringify(alone));
  assert.equal(alone.card.sessionName, 'kip4792');
  const twin = sendertoken.mint('kip4792');
  for (const t of [remote.token, twin.token]) {
    const who = sendertoken.resolve(t, paneless);
    assert.equal(who.ok, false, 'with two names under one key, a key-listed row took a token: ' + JSON.stringify(who));
    assert.equal(who[sendertoken.CLASH], true);
  }
});

test('#4792: a token minted before names were kept still works, and a #4763 clash still refuses it', () => {
  const [old] = legacyTokens('pell4792', 1);
  const one = fleet.install([fleet.agent('pell4792', { state: 'idle' })]);
  try {
    const who = sendertoken.resolve(old, one.roster);
    assert.equal(who.ok, true, 'an older token stopped working: ' + JSON.stringify(who));
    assert.equal(sendertoken.resolveName(old).name, null, 'an older token has no name to report');
  } finally { one.restore(); }
  const both = fleet.install([fleet.agent('Pell4792', { state: 'idle' }), fleet.agent('pell4792', { state: 'idle' })]);
  try {
    const who = sendertoken.resolve(old, both.roster);
    assert.equal(who.ok, false, 'an older token resolved while two agents share its key');
    assert.equal(who[sendertoken.CLASH], true);
    assert.match(who.because, /could not match that to one of your agents/);
    assert.equal(JSON.stringify(who).includes('clash'), false, 'the clash mark reached a serialized answer');
  } finally { both.restore(); }
});

test('#4792: a name that does not key to its file is read as no name (a hand-edited store is never trusted)', () => {
  const fs = require('node:fs');
  const t = sendertoken.mint('quill4792').token;
  const file = path.join(sendertoken.DIR, 'quill4792.json');
  const kept = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(kept.tokens[0].name, 'quill4792', 'CONTROL: mint records the name');
  kept.tokens[0].name = 'Someone-Else';
  fs.writeFileSync(file, JSON.stringify(kept), { mode: 0o600 });
  assert.equal(sendertoken.resolveName(t).name, null);
  const board = fleet.install([fleet.agent('Someone-Else', { state: 'idle' }), fleet.agent('quill4792', { state: 'idle' })]);
  try {
    const who = sendertoken.resolve(t, board.roster);
    assert.equal(who.ok, true);
    assert.equal(who.card.sessionName, 'quill4792', 'a rewritten name moved the token to another agent');
  } finally { board.restore(); }
});

test('#4792 review 1: an older token is refused once two names hold tokens under its key, even with one row', () => {
  const [old] = legacyTokens('ann4792', 1);
  sendertoken.mint('Ann4792');
  sendertoken.mint('ann4792');
  const one = fleet.install([fleet.agent('ann4792', { state: 'idle' })]);
  try {
    const who = sendertoken.resolve(old, one.roster);
    assert.equal(who.ok, false, 'an older token spoke as ann4792 though Ann4792 may hold it: ' + JSON.stringify(who && who.card && who.card.sessionName));
    assert.equal(who[sendertoken.CLASH], true, 'unmarked, so the paneless fallback would admit it by key');
  } finally { one.restore(); }
});

test('#4792 review 1: two named twins with only a key-listed row are refused, and that is logged once', () => {
  const warned = [];
  const orig = console.warn;
  console.warn = (m) => { warned.push(String(m)); };
  try {
    const big = sendertoken.mint('Lux4792').token;
    sendertoken.mint('lux4792');
    const paneless = realPanelessRows('lux4792');
    assert.equal(sendertoken.resolve(big, paneless).ok, false);
    assert.equal(sendertoken.resolve(big, paneless).ok, false);
    assert.equal(warned.filter((w) => w.includes('"lux4792"')).length, 1, 'not logged exactly once: ' + JSON.stringify(warned));
    assert.ok(!warned.join('\n').includes(big), 'the log line carried the token');
  } finally { console.warn = orig; }
});

test('#4792 review 2: one twin resolving does not re-arm the other twin\'s clash log', () => {
  const warned = [];
  const orig = console.warn;
  console.warn = (m) => { warned.push(String(m)); };
  try {
    const big = sendertoken.mint('Rue4792').token;   // named
    const fs = require('node:fs');
    const file = path.join(sendertoken.DIR, 'rue4792.json');
    const kept = JSON.parse(fs.readFileSync(file, 'utf8'));
    const old = require('node:crypto').randomBytes(32).toString('hex');
    kept.tokens.push({ token: old, instance: 'old', mintedAt: '2026-09-01T00:00:00.000Z' });   // an older token, no name
    fs.writeFileSync(file, JSON.stringify(kept), { mode: 0o600 });
    const both = fleet.install([fleet.agent('Rue4792', { state: 'idle' }), fleet.agent('rue4792', { state: 'idle' })]);
    try {
      for (let i = 0; i < 5; i += 1) {
        assert.equal(sendertoken.resolve(big, both.roster).ok, true, 'the named twin stopped resolving');
        assert.equal(sendertoken.resolve(old, both.roster).ok, false, 'the older token resolved while two rows share its key');
      }
    } finally { both.restore(); }
    assert.equal(warned.filter((w) => w.includes('"rue4792"')).length, 1, 'the clash log is not bounded: ' + warned.length + ' lines');
  } finally { console.warn = orig; }
});

test('#4844 review 1: revoke stays whole-key, so a paneless agent removed by its KEY spelling cannot keep speaking', () => {
  /* A Windows or remote agent "Pax4844" is minted under its typed name but listed, removed and created by its key
     "pax4844" (status.js). A narrowed revoke kept its tokens and took a bystander's instead (measured in review). */
  const typed = sendertoken.mint('Pax4844').token;
  const bystander = sendertoken.mint('pax4844').token;
  assert.equal(sendertoken.revoke('pax4844').ok, true);
  assert.equal(sendertoken.resolveName(typed).ok, false, 'the removed paneless agent\'s token still resolves');
  assert.equal(sendertoken.resolveName(bystander).ok, false, 'revoke is whole-key by design: the other name is over-revoked, never under');
  // And by the typed spelling, the same.
  const t2 = sendertoken.mint('Pax4844').token;
  const b2 = sendertoken.mint('pax4844').token;
  assert.equal(sendertoken.revoke('Pax4844').ok, true);
  assert.equal(sendertoken.resolveName(t2).ok || sendertoken.resolveName(b2).ok, false, 'a revoke left a token under its key');
});

test('#4844: one name\'s untagged sweep keeps another name\'s tokens under the same key', () => {
  const mine = sendertoken.mint('Zia4844', { launcher: 'supervisor:Zia4844' });
  const oldRun = sendertoken.mint('Zia4844').token;            // untagged, this agent's
  const theirs = sendertoken.mint('zia4844').token;            // untagged (adopt / Windows), the other agent's
  const r = sendertoken.retireLauncher('Zia4844', 'supervisor:Zia4844', mine.instance, { untagged: true });
  assert.equal(r.ok, true);
  assert.equal(sendertoken.resolveName(mine.token).ok, true, 'the kept run was swept');
  assert.equal(sendertoken.resolveName(oldRun).ok, false, 'this agent\'s own untagged run survived its sweep');
  assert.equal(sendertoken.resolveName(theirs).ok, true, 'Zia4844\'s sweep took zia4844\'s token');
});

test('#4844 review 2: the narrowed sweep still takes an unnamed older token, and takes all when this name is absent', () => {
  const fs = require('node:fs');
  const mine = sendertoken.mint('Oak4844', { launcher: 'supervisor:Oak4844' });
  const theirs = sendertoken.mint('oak4844').token;
  const file = path.join(sendertoken.DIR, 'oak4844.json');
  const kept = JSON.parse(fs.readFileSync(file, 'utf8'));
  const old = require('node:crypto').randomBytes(32).toString('hex');
  kept.tokens.push({ token: old, instance: 'old' });   // a past run's token from before names were kept: no name, no launcher
  fs.writeFileSync(file, JSON.stringify(kept), { mode: 0o600 });
  sendertoken.retireLauncher('Oak4844', 'supervisor:Oak4844', mine.instance, { untagged: true });
  const after = JSON.parse(fs.readFileSync(file, 'utf8')).tokens.map((t) => t.token);
  assert.equal(after.includes(old), false, 'the unnamed older token survived the sweep (it would resolve by key once the other name is gone)');
  assert.equal(after.includes(theirs), true, 'CONTROL: the other name\'s token is still kept');
  // A sweep under a spelling no token carries does not narrow: every untagged token goes, as before #4844.
  const a = sendertoken.mint('Elm4844', { launcher: 'supervisor:ELM4844' });
  const b = sendertoken.mint('elm4844').token;
  const c = sendertoken.mint('Elm4844').token;
  sendertoken.retireLauncher('ELM4844', 'supervisor:ELM4844', a.instance, { untagged: true });
  const left = JSON.parse(fs.readFileSync(path.join(sendertoken.DIR, 'elm4844.json'), 'utf8')).tokens.map((t) => t.token);
  assert.equal(left.includes(b) || left.includes(c), false, 'a sweep by an absent spelling narrowed anyway');
});

test('#4763 review 3: a clash logs once per clash, and a clean resolve re-arms it', () => {
  const warned = [];
  const orig = console.warn;
  console.warn = (m) => { warned.push(String(m)); };
  try {
    // #4792: named tokens no longer clash (each resolves to its own agent); the #4763 refusal is for older tokens.
    const [t] = legacyTokens('zed4763', 1);
    const both = fleet.install([fleet.agent('Zed4763', { state: 'idle' }), fleet.agent('zed4763', { state: 'idle' })]);
    try { sendertoken.resolve(t, both.roster); sendertoken.resolve(t, both.roster); } finally { both.restore(); }
    assert.equal(warned.filter((w) => w.includes('"zed4763"')).length, 1, 'a clash was not logged exactly once: ' + JSON.stringify(warned));
    const one = fleet.install([fleet.agent('zed4763', { state: 'idle' })]);
    try { assert.equal(sendertoken.resolve(t, one.roster).ok, true, 'CONTROL: one twin resolves'); } finally { one.restore(); }
    const again = fleet.install([fleet.agent('Zed4763', { state: 'idle' }), fleet.agent('zed4763', { state: 'idle' })]);
    try { sendertoken.resolve(t, again.roster); } finally { again.restore(); }
    assert.equal(warned.filter((w) => w.includes('"zed4763"')).length, 2, 'a clash after a clean resolve was not logged again');
    assert.ok(!warned.join('\n').includes(t), 'the log line carried the token');
  } finally { console.warn = orig; }
});

test('the body still cannot name the sender: an unissued token is refused, not believed', () => {
  const board = fleet.install([fleet.agent('renet-windows', { state: 'idle' })]);
  try {
    const who = sendertoken.resolve('a'.repeat(64), board.roster);
    assert.equal(who.ok, false);
    assert.match(who.because, /could not match that to one of your agents/);
  } finally { board.restore(); }
});

test('presenting nothing fails with its own sentence, so a caller can tell it forgot the token', () => {
  const board = fleet.install([fleet.agent('renet-windows', { state: 'idle' })]);
  try {
    const who = sendertoken.resolve('', board.roster);
    assert.equal(who.ok, false);
    assert.match(who.because, /no sender token was presented/);
  } finally { board.restore(); }
});

test('the roster tie decides, not the token: an untied row cannot speak even holding a real token', () => {
  /* `fleet.stranger` is a pane whose session name is not ours -- somebody
     else's claim on the name -- which is exactly what `isNamedOurs` refuses.
     The real thing, rather than a literal asserting what I believe it looks
     like. */
  const board = fleet.install([fleet.stranger('borrowed-name')]);
  try {
    const minted = sendertoken.mint('borrowed-name');
    assert.equal(minted.ok, true);
    const who = sendertoken.resolve(minted.token, board.roster);
    assert.equal(who.ok, false);
    assert.match(who.because, /could not match that to one of your agents/);
  } finally { board.restore(); }
});

test('a revoked token stops resolving, which is how a deleted agent stops being able to speak', () => {
  const board = fleet.install([fleet.agent('going-away', { state: 'idle' })]);
  try {
    const minted = sendertoken.mint('going-away');
    assert.equal(sendertoken.resolve(minted.token, board.roster).ok, true);
    sendertoken.revoke('going-away');
    assert.equal(sendertoken.resolve(minted.token, board.roster).ok, false);
  } finally { board.restore(); }
});

test('#570: two launches of one agent BOTH resolve, and are told apart by instance', () => {
  /* The point of the change. Under #1000 the second mint invalidated the
     first, so two live runs were indistinguishable AND one of them silently
     stopped being able to speak. Both are wrong: two runs is a real situation
     and the record has to be able to show it. */
  const board = fleet.install([fleet.agent('twice', { state: 'idle' })]);
  try {
    const one = sendertoken.mint('twice');
    const two = sendertoken.mint('twice');
    assert.notEqual(one.token, two.token);
    assert.notEqual(one.instance, two.instance, 'two launches share an instance id');

    const a = sendertoken.resolve(one.token, board.roster);
    const b = sendertoken.resolve(two.token, board.roster);
    assert.equal(a.ok, true); assert.equal(b.ok, true);
    assert.equal(a.card.sessionName, b.card.sessionName, 'they are the same agent');
    assert.equal(a.instance, one.instance);
    assert.equal(b.instance, two.instance);
  } finally { board.restore(); }
});

test('#570: live() is the detection -- a second run of one agent is VISIBLE, not silent', () => {
  const board = fleet.install([fleet.agent('doubled', { state: 'idle' })]);
  try {
    assert.deepEqual(sendertoken.live('doubled'), [], 'an agent that never launched has no live run');
    const one = sendertoken.mint('doubled');
    assert.equal(sendertoken.live('doubled').length, 1);
    const two = sendertoken.mint('doubled');
    /* THIS is the line that answers the question four external checks could not
       on 2026-08-26: is more than one of this agent running right now. */
    assert.equal(sendertoken.live('doubled').length, 2, 'a second live run did not show');

    sendertoken.retire('doubled', one.instance);
    assert.deepEqual(sendertoken.live('doubled'), [two.instance], 'retiring one run took the other with it');
    assert.equal(sendertoken.resolve(one.token, board.roster).ok, false, 'a retired run can still speak');
    assert.equal(sendertoken.resolve(two.token, board.roster).ok, true, 'the surviving run was silenced');
  } finally { board.restore(); }
});

test('#4530: retireLauncher drops that launcher\'s other runs, and only that launcher\'s', () => {
  const board = fleet.install([fleet.agent('relaunched', { state: 'idle' })]);
  try {
    const remote = sendertoken.mint('relaunched');   // no launcher: a remote agent's, or one minted before #4530
    const other = sendertoken.mint('relaunched', { launcher: 'supervisor:relaunched-discord' });
    const first = sendertoken.mint('relaunched', { launcher: 'supervisor:relaunched' });
    const second = sendertoken.mint('relaunched', { launcher: 'supervisor:relaunched' });
    assert.equal(sendertoken.live('relaunched').length, 4, 'minting alone must drop nothing (a launch that loses its session race)');
    assert.deepEqual(sendertoken.retireLauncher('relaunched', 'supervisor:relaunched', second.instance), { ok: true, retired: 1 });
    assert.equal(sendertoken.resolve(first.token, board.roster).ok, false, 'the previous run from this launcher still resolves');
    assert.equal(sendertoken.resolve(second.token, board.roster).ok, true, 'the kept run was cut off');
    assert.equal(sendertoken.resolve(remote.token, board.roster).ok, true, 'a token with no launcher was retired');
    assert.equal(sendertoken.resolve(other.token, board.roster).ok, true, 'another launcher\'s token was retired');
    assert.deepEqual(sendertoken.retireLauncher('relaunched', 'supervisor:relaunched', second.instance), { ok: true, retired: 0 }, 'a second call is a no-op');
    assert.equal(sendertoken.retireLauncher('relaunched', '', second.instance).ok, false, 'an empty launcher would match every untagged token');
  } finally { board.restore(); }
});

test('#4530: retireLauncher that leaves nothing removes the file, like retire', () => {
  const board = fleet.install([fleet.agent('onlyone', { state: 'idle' })]);
  try {
    sendertoken.mint('onlyone', { launcher: 'supervisor:onlyone' });
    assert.deepEqual(sendertoken.retireLauncher('onlyone', 'supervisor:onlyone', 'not-a-live-instance'), { ok: true, retired: 1 });
    assert.deepEqual(sendertoken.live('onlyone'), []);
    assert.equal(sendertoken.keys().includes('onlyone'), false);
  } finally { board.restore(); }
});

test('#570: revoke carries the guarantee mint used to -- a recreated agent inherits nothing', () => {
  /* 🛑 THE SEMANTIC THAT MOVED. #1000 relied on mint rotating. Minting now
     appends, so the creation path MUST revoke. This test is the contract. */
  const board = fleet.install([fleet.agent('recreated', { state: 'idle' })]);
  try {
    const first = sendertoken.mint('recreated');
    assert.equal(sendertoken.resolve(first.token, board.roster).ok, true);
    sendertoken.revoke('recreated');
    const second = sendertoken.mint('recreated');
    assert.equal(sendertoken.resolve(first.token, board.roster).ok, false, 'the old run kept its voice through a recreate');
    assert.equal(sendertoken.resolve(second.token, board.roster).ok, true);
  } finally { board.restore(); }
});

test('#570: a #1000 single-token file still resolves, read as the `legacy` instance', () => {
  /* Migration is silent and one-way, so an agent holding a token minted before
     this change does not go mute. `legacy` rather than null, so a reader can
     see WHAT it is instead of guessing. */
  const board = fleet.install([fleet.agent('oldshape', { state: 'idle' })]);
  try {
    fs.mkdirSync(sendertoken.DIR, { recursive: true });
    const old = 'e'.repeat(64);
    fs.writeFileSync(path.join(sendertoken.DIR, 'oldshape.json'),
      JSON.stringify({ token: old, mintedAt: '2026-08-26T20:00:00.000Z' }), { mode: 0o600 });
    const who = sendertoken.resolve(old, board.roster);
    assert.equal(who.ok, true);
    assert.equal(who.instance, 'legacy');
    assert.deepEqual(sendertoken.live('oldshape'), ['legacy']);
  } finally { board.restore(); }
});

test('#570: the live list is capped, and it is the OLDEST run that is dropped', () => {
  /* A backstop against an agent restarted in a loop, not a policy. The newest
     run is the one still speaking, so age is the right thing to drop on. */
  const board = fleet.install([fleet.agent('loopy', { state: 'idle' })]);
  try {
    const first = sendertoken.mint('loopy');
    for (let i = 0; i < sendertoken.MAX_LIVE; i++) sendertoken.mint('loopy');
    assert.equal(sendertoken.live('loopy').length, sendertoken.MAX_LIVE);
    assert.equal(sendertoken.resolve(first.token, board.roster).ok, false, 'the oldest run survived the cap');
  } finally { board.restore(); }
});

test('one agent\'s token never resolves to another, which is the impersonation a pane id allows', () => {
  const board = fleet.install([
    fleet.agent('agent-one', { state: 'idle' }),
    fleet.agent('agent-two', { state: 'idle' }),
  ]);
  try {
    const mine = sendertoken.mint('agent-one');
    const who = sendertoken.resolve(mine.token, board.roster);
    assert.equal(who.ok, true);
    assert.equal(who.card.sessionName, 'agent-one');
  } finally { board.restore(); }
});

test('a stale token whose agent is not on the roster reads exactly like one we never issued', () => {
  const board = fleet.install([fleet.agent('someone-else', { state: 'idle' })]);
  try {
    const minted = sendertoken.mint('vanished');
    const who = sendertoken.resolve(minted.token, board.roster);
    assert.equal(who.ok, false);
    /* Not "that agent is gone": that sentence would confirm the token was once
       real, which is a yes/no oracle for anything guessing. */
    assert.match(who.because, /could not match that to one of your agents/);
  } finally { board.restore(); }
});

test('the token is kept owner-only, because it is the agent\'s ability to speak as itself', { skip: NO_POSIX_MODES }, () => {
  sendertoken.mint('perms-check');
  const file = path.join(sendertoken.DIR, 'perms-check.json');
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
});

/* 🛑 #1761. THE ARM ABOVE PASSES WITHOUT THE FIX, AND THAT IS THE WHOLE POINT.
   `writeFileSync(..., { mode })` and `mkdirSync(..., { mode })` apply the mode ON
   CREATE ONLY. On a path that already exists they are SILENTLY IGNORED, so a fresh
   mint lands at 0600 whether or not anything chmods, and an assertion built on one
   cannot fail for the bug it appears to guard.

   ⇒ The arms below PLANT A LOOSE MODE FIRST. Every line of the fix is perturbed
   individually and the full matrix lives in the branch plan.
   ⚠️ An earlier version of this comment described "removing the file chmod" and said
   the dir chmod reddens one arm. THERE IS NO CHMOD ON THE TARGET any more, and the
   dir chmod reddens TWO. Restate from the matrix, not from memory. */

test('#1761: a token file that is ALREADY loose is tightened on the next mint', { skip: NO_POSIX_MODES }, () => {
  sendertoken.mint('loose-file');
  const file = path.join(sendertoken.DIR, 'loose-file.json');
  fs.chmodSync(file, 0o644);
  // PRECONDITION: if the plant did not take, the assertion below proves nothing.
  assert.equal(fs.statSync(file).mode & 0o777, 0o644,
    'the loose mode was not planted, so this arm cannot fail for the right reason');
  sendertoken.mint('loose-file');
  assert.equal(fs.statSync(file).mode & 0o777, 0o600,
    'a pre-existing world-readable token file survived a mint: anyone on the box can read this agent\'s ability to speak as itself');
});

test('#1761: the secret never occupies the loose file, because the write is temp-then-rename', () => {
  sendertoken.mint('no-window');
  const file = path.join(sendertoken.DIR, 'no-window.json');
  fs.chmodSync(file, 0o644);
  /* #9437: bigint, because an NTFS file id past 2^53 rounds as a number, so the temp file's id and the old file's could
     read as equal (#7229) and this arm reddened once on the Windows runner with the write correct. */
  const before = fs.statSync(file, { bigint: true }).ino;
  if (!NO_POSIX_MODES) {
    assert.equal(fs.statSync(file).mode & 0o777, 0o644,
      'the loose mode was not planted, so this arm cannot fail for the right reason');
  }

  sendertoken.mint('no-window');

  /* 🛑 THE INODE IS THE OBSERVABLE FOR "NO WINDOW". A write-then-chmod REUSES the
     inode, so the freshly minted secret sits in the old, loose file until the chmod
     lands. Measured on that shape: 644 immediately after the write, secret readable.
     A temp-then-rename REPLACES the inode, so the target is never briefly loose and
     never partially written. Asserting the mode alone cannot tell those apart: both
     end at 0600. */
  assert.notEqual(fs.statSync(file, { bigint: true }).ino, before,
    'the token was written in place, so the secret sat in the pre-existing loose file until the chmod');
  if (!NO_POSIX_MODES) assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  /* 🛑 `endsWith('.tmp')`, NOT `includes('.tmp-')`. The old temp name was
     `<file>.tmp-<pid>`; the current one is `<file>.kosmos-<pid>-<start>-<seq>.tmp`,
     which contains `.tmp` and NEVER `.tmp-`. The old filter matched nothing, so this
     assertion had two identical outcomes: a reviewer added a deliberate leak after
     the rename and the suite stayed fully green. I broke this guard myself by
     renaming the temp, which is the "controls keyed on the old wording are now
     vacuous" failure in one file. */
  assert.deepEqual(fs.readdirSync(sendertoken.DIR).filter((f) => f.endsWith('.tmp')), [],
    'a temp file was left behind');
});

/* 🛑 THE PROPERTY, NOT THE PATH. The fallback is now nearly unreachable by design:
   the temp name carries pid + start time + counter, so `wx` fails only for a planted
   file at an unpredictable path. Contriving reachability would test the contrivance.
   ⇒ This arm asserts what BOTH paths must guarantee instead: a symlink at the token
   path never causes a write through it. `renameSync` replaces the link on the main
   path; `O_NOFOLLOW` makes the fallback throw rather than follow. */
test('#1761: a symlink planted at the token path is never written through', () => {
  const victim = path.join(SANDBOX, 'victim.txt');
  fs.writeFileSync(victim, 'ORIGINAL');
  const linked = path.join(sendertoken.DIR, 'linked.json');
  fs.mkdirSync(sendertoken.DIR, { recursive: true, mode: 0o700 });
  fs.symlinkSync(victim, linked);
  assert.equal(fs.lstatSync(linked).isSymbolicLink(), true,
    'the symlink was not planted, so this arm cannot fail for the right reason');

  sendertoken.mint('linked');

  assert.equal(fs.readFileSync(victim, 'utf8'), 'ORIGINAL',
    'the token was written THROUGH the symlink into another file');
  assert.equal(fs.lstatSync(linked).isSymbolicLink(), false,
    'the token path is still a symlink, so a later write would follow it');
});

/* 🛑 THIS ARM EXISTS BECAUSE "TEST THE PROPERTY, NOT THE PATH" GAVE ZERO COVERAGE ON
   THE FALLBACK. A reviewer measured it: deleting `O_NOFOLLOW` left the suite fully
   green, because the symlink arm above only ever drives the rename path. The fix was
   real and unguarded, which is a fix one edit away from being silently removed.
   ⇒ Forcing the fallback needs a seam, so `renameSync` is stubbed to throw. That is a
   contrivance, and it is the right one: it drives REAL production code down a path
   that a crash or a planted temp reaches for real. */
test('#1761: the FALLBACK path also refuses a symlink, not just the rename path', () => {
  const victim = path.join(SANDBOX, 'fallback-victim.txt');
  fs.writeFileSync(victim, 'ORIGINAL');
  const linked = path.join(sendertoken.DIR, 'fb-linked.json');
  fs.mkdirSync(sendertoken.DIR, { recursive: true, mode: 0o700 });
  fs.symlinkSync(victim, linked);

  const realRename = fs.renameSync;
  fs.renameSync = () => { const e = new Error('forced'); e.code = 'EXDEV'; throw e; };
  let res;
  try {
    res = sendertoken.mint('fb-linked');
  } finally {
    fs.renameSync = realRename;
  }

  assert.equal(res.ok, false,
    'the fallback wrote a token through a symlink instead of refusing');
  /* 🛑 WHICH REFUSAL. `ok:false` alone passes when the KERNEL refuses via O_NOFOLLOW, which
     is what happens on macOS and is why deleting the production call to
     `refuseSymlinkTarget` left this arm GREEN. On win32 there is no kernel refusal. Pinning
     the SENTENCE is what makes this arm speak about the platform we ship to and cannot run
     here: our own refusal says so in words, the kernel's says ELOOP. */
  /* ⚠️ THE PHRASE MOVED WHEN THE WRITER WAS EXTRACTED (#1787): it now says
     "a secret" rather than "a token", because one writer serves tokens and
     credentials alike. This arm caught that rename immediately, which is what it
     is for. The property being pinned is UNCHANGED: the refusal must come from
     OUR code and not from the kernel's ELOOP, and the sentence is the only thing
     that separates them. */
  /* ⚠️ PINS THE CODE, NOT THE SENTENCE, AND THAT CHANGED FOR A REASON. `mint` now
     reports `e.code` rather than `e.message`, because the message carries the
     absolute path of the token file. The code still discriminates ours from the
     kernel's because ours is deliberately NOT `ELOOP`: see securewrite.js. */
  assert.match(res.because, /ERR_KOSMOS_SYMLINK/,
    'the refusal came from the kernel, not from refuseSymlinkTarget: on win32 there is no '
    + 'kernel to refuse, so this path would follow the symlink');
  assert.equal(fs.readFileSync(victim, 'utf8'), 'ORIGINAL',
    'the fallback followed the symlink and overwrote another file');
  assert.deepEqual(fs.readdirSync(sendertoken.DIR).filter((f) => f.endsWith('.tmp')), [],
    'the forced-failure path left a temp behind');
});

/* 🛑 THE FALLBACK'S OWN TIGHTENING STEP. Deleting `fchmodSync` there left the suite
   fully green: measured, the fallback produced mode 644, THE EXACT BUG THIS CARD
   EXISTS TO FIX, on a path nothing watched. */
test('#1761: the FALLBACK tightens a pre-existing loose file, not just the rename path', () => {
  sendertoken.mint('fb-loose');
  const file = path.join(sendertoken.DIR, 'fb-loose.json');
  fs.chmodSync(file, 0o644);
  if (!NO_POSIX_MODES) {
    assert.equal(fs.statSync(file).mode & 0o777, 0o644,
      'the loose mode was not planted, so this arm cannot fail for the right reason');
  }

  const realRename = fs.renameSync;
  fs.renameSync = () => { const e = new Error('forced'); e.code = 'EXDEV'; throw e; };
  let res;
  try { res = sendertoken.mint('fb-loose'); } finally { fs.renameSync = realRename; }

  assert.equal(res.ok, true, 'the forced fallback failed to mint at all');
  if (!NO_POSIX_MODES) {
    assert.equal(fs.statSync(file).mode & 0o777, 0o600,
      'the FALLBACK left a pre-existing token world-readable');
  }
  assert.deepEqual(fs.readdirSync(sendertoken.DIR).filter((f) => f.endsWith('.tmp')), [],
    'the fallback left a temp behind');
});

/* 🛑 TWO STATED PROPERTIES THAT NOTHING WATCHED, both of them prior passes' findings.
   The DIRECTORY must be tightened BEFORE anything is written (pass 1's hoist), and the
   temp name must be UNIQUE PER RUN so a crash cannot wedge it (pass 3's finding).
   Both were reported GREEN under mutation, so this arm observes them from inside the
   write itself rather than from the end state, which cannot distinguish them. */
test('#1761: the directory is already tight WHEN the token is written, and the temp name is unique', () => {
  sendertoken.mint('observe');
  fs.chmodSync(sendertoken.DIR, 0o755);

  /* The temp is CREATED by openSync('wx') and written through its fd (#1787's
     iteration-9 fix), so the create is where the directory's mode is observed. */
  const realOpen = fs.openSync;
  const seen = { dirMode: null, names: [], flags: [] };
  fs.openSync = function (target, flags, ...rest) {
    /* EVERY open under DIR, whatever the flags: filtering on 'wx' here would make
       the flags assertion below tautological. */
    /* #5434: below DIR, not DIR itself, which securewrite now opens to flush the rename. */
    if (typeof target === 'string' && target.startsWith(sendertoken.DIR + path.sep)) {
      if (seen.dirMode === null) seen.dirMode = fs.statSync(sendertoken.DIR).mode & 0o777;
      seen.names.push(path.basename(target));
      seen.flags.push(flags);
    }
    return realOpen.call(fs, target, flags, ...rest);
  };
  try {
    sendertoken.mint('observe');
    sendertoken.mint('observe');
  } finally { fs.openSync = realOpen; }

  if (!NO_POSIX_MODES) {
    assert.equal(seen.dirMode, 0o700,
      'the token was written while the directory was still world-readable: the hoist is undone');
  }
  const temps = seen.names.filter((n) => n.endsWith('.tmp'));
  assert.equal(temps.length, 2, 'expected one temp per mint');
  assert.notEqual(temps[0], temps[1],
    'two mints reused the same temp name, so one stale file from a crash wedges every later mint');

  /* 🛑 `wx` IS OBSERVED AS A CALL FLAG, not grepped from source. It is the only thing
     that refuses a file already sitting at the temp path, and a planted file there is
     one we must NOT overwrite. Dropping it left every other arm green, because a
     unique name makes a collision essentially unreachable in a test: the flag's whole
     value is for the case a test cannot easily construct. */
  assert.deepEqual(seen.flags, ['wx', 'wx'],
    'the temp was written without the wx flag, so a planted file at that path would be overwritten');
});

/* 🛑 THE EEXIST GUARD IS LOAD-BEARING, NOT DECORATIVE. `wx` means a file already at
   the temp path makes the write throw, and unlinking THEN would delete somebody else's
   file. Replacing the guard with `if (true)` left the suite fully green, so this arm
   plants a file at the exact temp path and asserts it survives. */
test('#1761: a planted file at the temp path is never deleted by the cleanup', () => {
  sendertoken.mint('eexist');
  const realOpen = fs.openSync;
  let planted = null;
  fs.openSync = function (target, flags, ...rest) {
    if (typeof target === 'string' && target.endsWith('.tmp') && flags === 'wx' && planted === null) {
      planted = target;
      fs.writeFileSync(target, 'SOMEBODY ELSE FILE');
      /* then the REAL wx open, which the kernel refuses with EEXIST */
    }
    return realOpen.call(fs, target, flags, ...rest);
  };
  try { sendertoken.mint('eexist'); } finally { fs.openSync = realOpen; }

  assert.notEqual(planted, null, 'the temp write was never attempted, so this arm proves nothing');
  assert.equal(fs.existsSync(planted), true,
    'the cleanup deleted a file it did not create');
  assert.equal(fs.readFileSync(planted, 'utf8'), 'SOMEBODY ELSE FILE',
    'the cleanup overwrote a file it did not create');
  fs.unlinkSync(planted);
});

/* 🛑 A RESTRICTIVE UMASK CLEARS THE OWNER BITS TOO. Measured: `flag:'wx', mode:0600`
   under umask 0600 creates the file at mode 0, which the agent cannot read back. The
   chmod on the temp is what restores it, and removing that chmod left the suite green.
   ⚠️ NOT the reason first written here: umask only CLEARS, so it can never widen a
   create-time mode. */
test('#1761: a restrictive umask cannot leave the token unreadable by its owner', () => {
  const old = process.umask(0o600);
  try {
    sendertoken.mint('umask-check');
    const file = path.join(sendertoken.DIR, 'umask-check.json');
    if (!NO_POSIX_MODES) {
      assert.equal(fs.statSync(file).mode & 0o777, 0o600,
        'a restrictive umask left the token at a mode the agent cannot read');
    }
    assert.ok(JSON.parse(fs.readFileSync(file, 'utf8')).tokens.length >= 1,
      'the token could not be read back');
  } finally { process.umask(old); }
});

/* 🛑 O_TRUNC AND THE CREATE MODE ON THE FALLBACK, both previously unwatched.
   Dropping O_TRUNC leaves trailing bytes when the token list SHRINKS, corrupting the
   JSON and losing EVERY token, not just the removed one. Dropping the mode argument
   creates at 0666 minus umask. */
test('#1761: the FALLBACK truncates and creates tight, so a shrinking list cannot corrupt it', () => {
  sendertoken.mint('trunc');
  sendertoken.mint('trunc');
  sendertoken.mint('trunc');
  const file = path.join(sendertoken.DIR, 'trunc.json');
  const big = fs.statSync(file).size;
  /* 🛑 DO NOT UNLINK. An earlier version of this arm removed the file first, which made
     the fallback a FRESH create where O_TRUNC is irrelevant: the arm was VACUOUS for the
     line it was written to guard. The file must EXIST and be LARGER for truncation to
     mean anything, so the token list is shrunk in place instead. */
  fs.writeFileSync(file, JSON.stringify({ tokens: [] }) + 'X'.repeat(big + 2000));
  const padded = fs.statSync(file).size;
  assert.ok(padded > big, 'the file was not padded, so a truncation failure would be invisible');

  const realRename = fs.renameSync;
  fs.renameSync = () => { const e = new Error('forced'); e.code = 'EXDEV'; throw e; };
  let res;
  try { res = sendertoken.mint('trunc'); } finally { fs.renameSync = realRename; }

  assert.equal(res.ok, true, 'the forced fallback failed to mint');
  assert.ok(fs.statSync(file).size < padded,
    'the fallback did not truncate: trailing bytes from the larger previous content survived');
  assert.doesNotThrow(() => JSON.parse(fs.readFileSync(file, 'utf8')),
    'the fallback left unparseable JSON, which loses EVERY token, not just the removed one');
  if (!NO_POSIX_MODES) {
    assert.equal(fs.statSync(file).mode & 0o777, 0o600,
      'the fallback created the token at a loose mode');
  }
});

/* #1787: the refusal arms that were here now live in `engine/securewrite.test.js`,
   beside the function they test. They were #1761's proof and are worth reading, but
   keeping a second copy against the SAME module is two copies of one fact and would
   drift: the copy there is also stronger, because it guards the CALL from
   `writeSecret` as well as the function body, which this one never did. */

test('#1761: a token DIRECTORY that is already loose is tightened too', { skip: NO_POSIX_MODES }, () => {
  sendertoken.mint('loose-dir');
  fs.chmodSync(sendertoken.DIR, 0o755);
  assert.equal(fs.statSync(sendertoken.DIR).mode & 0o777, 0o755,
    'the loose dir mode was not planted, so this arm cannot fail for the right reason');
  sendertoken.mint('loose-dir');
  assert.equal(fs.statSync(sendertoken.DIR).mode & 0o777, 0o700,
    'a world-readable token DIRECTORY survived a mint: 0600 on each file still lets anyone list whose tokens exist');
});

/* --------------------------------------------------------------------------
   resolveName: the roster-free reading, for the caller trying to establish
   that a paneless agent exists at all (#1112 phase 1).
   -------------------------------------------------------------------------- */

test('resolveName finds the agent WITHOUT a roster -- the whole point', () => {
  const tok = sendertoken.mint('paneless-one').token;
  const got = sendertoken.resolveName(tok);
  assert.equal(got.ok, true, 'a freshly minted token did not resolve by name: ' + got.because);
  assert.equal(got.key, 'paneless-one', 'resolved to the wrong agent: ' + got.key);
});

/* 🛑 THE ARM THAT MAKES IT WORTH HAVING. `resolve` refuses this exact case,
   because the roster has no card for an agent with no pane. If both refuse,
   the heartbeat can never say "I am here" from a machine without tmux. */
test('resolve REFUSES what resolveName accepts, when there is no pane', () => {
  const tok = sendertoken.mint('paneless-two').token;
  const withRoster = sendertoken.resolve(tok, []);
  assert.equal(withRoster.ok, false, 'resolve accepted an agent that is in no roster');
  assert.equal(sendertoken.resolveName(tok).ok, true,
    'resolveName also refused; a valid token from a tmux-less machine would be unable to identify itself at all');
});

/* ⚠️ THE DISCLOSURE PROPERTY resolve() DOCUMENTS MUST SURVIVE. A distinct
   message for "issued but gone" would confirm the token was once real. */
test('every refusal reads the same, so a probe cannot confirm a token was real', () => {
  const retired = sendertoken.mint('paneless-three').token;
  sendertoken.revoke('paneless-three');
  const gone = sendertoken.resolveName(retired);
  const neverIssued = sendertoken.resolveName('0'.repeat(64));
  assert.equal(gone.ok, false);
  assert.equal(neverIssued.ok, false);
  assert.equal(gone.because, neverIssued.because,
    'a revoked token gives a different message from an unissued one, which confirms it was once real');
});

test('a revoked token cannot heartbeat: revoke still cuts an agent off on this path', () => {
  const tok = sendertoken.mint('paneless-four').token;
  assert.equal(sendertoken.resolveName(tok).ok, true, 'precondition: it resolves before revoke');
  sendertoken.revoke('paneless-four');
  assert.equal(sendertoken.resolveName(tok).ok, false,
    'a revoked token still resolves by name; revoke would no longer cut an agent off');
});

test('an empty token is refused with its own reason, not the generic one', () => {
  const r = sendertoken.resolveName('');
  assert.equal(r.ok, false);
  assert.match(r.because, /no sender token was presented/);
});

/**
 * 🛑 THE REFUSALS MUST BE INDISTINGUISHABLE, AND THAT IS A SECURITY PROPERTY.
 *
 * A caller must not be able to tell whether a token was ever real. "Never issued",
 * "issued then revoked", "issued but the roster row is gone" and "no such token here"
 * are four different internal states and one external answer.
 *
 * ⚠️ WHY THIS TEST EXISTS RATHER THAN A COMMENT. Until 2026-08-27 the property was held
 * by FOUR separate string literals that happened to match. Nothing kept them in sync,
 * and the suite would have stayed green while somebody made one of them more helpful.
 * Recorded on #1112 as resting on "a returned string I control", singular. It was four.
 * They are one constant now, and this is what keeps them one.
 */
test('every refusal that must hide whether a token was real says the SAME sentence', () => {
  const board = fleet.install([fleet.agent('renet-windows', { state: 'idle' })]);
  try {
    const minted = sendertoken.mint('renet-windows');
    assert.equal(minted.ok, true);

    // a token that was never issued: matches no file
    const never = sendertoken.resolve('b'.repeat(64), board.roster);
    // a real token whose roster row is gone: issued, then the agent left the board
    const orphaned = sendertoken.resolve(minted.token, []);

    assert.equal(never.ok, false);
    assert.equal(orphaned.ok, false);
    assert.equal(
      never.because, orphaned.because,
      'a never-issued token and a revoked one gave different answers, which discloses that the second was once real',
    );

    // the name-only path owes the same answer
    const byName = sendertoken.resolveName('c'.repeat(64));
    assert.equal(byName.ok, false);
    assert.equal(byName.because, never.because, 'resolveName drifted from resolve');
  } finally {
    fleet.restore();
  }
});

test('CONTROL: the sentence is one constant, not four literals that happen to agree', () => {
  /* Without this, the test above passes on a file with four copies, which is exactly
     the state that produced the finding. It asserts the STRUCTURE, not the behaviour:
     behaviour agreeing today is what made the fragility invisible. */
  const src = fs.readFileSync(path.join(__dirname, 'sendertoken.js'), 'utf8');
  const literal = "'we could not match that to one of your agents'";
  const copies = src.split(literal).length - 1;
  assert.equal(copies, 1, `the refusal sentence is written out ${copies} times; it must exist once, as NO_MATCH`);
  assert.ok(src.includes('const NO_MATCH ='), 'NO_MATCH is gone; the refusals are loose again');
});

// ⚠️ THE FOURTH REFUSAL SITE, WHICH THE OTHER THREE TESTS DO NOT REACH.
// Measured 2026-08-27 before landing this branch: perturbing the refusal at
// sendertoken.js:206, :209 and :242 each turned this suite red, and perturbing
// the ENOENT branch at :191 did NOT. Three of four covered reads as covered.
//
// 🛑 AND THE FIRST VERSION OF THIS TEST WAS DECORATIVE. It used
// assert.match(because, /could not match.../), which is a SUBSTRING match, so
// appending " (diverged)" to that one site still passed. The tests that catch
// divergence compare two paths to EACH OTHER. A regex proves the sentence is
// present; only equality proves it is the SAME sentence, which is the whole
// point of hoisting it to a constant.
test('the refusal when no token directory exists is the SAME string as the other paths', () => {
  const reference = sendertoken.resolve('', []).ok === false
    ? sendertoken.resolve('a'.repeat(64), []).because
    : null;
  const dir = sendertoken.DIR;
  const moved = dir + '.moved-for-this-test';
  const existed = fs.existsSync(dir);
  if (existed) fs.renameSync(dir, moved);
  try {
    assert.equal(fs.existsSync(dir), false, 'the directory survived, so this test proves nothing');
    const enoent = sendertoken.resolve('a'.repeat(64), []);
    assert.equal(enoent.ok, false);
    if (existed) fs.renameSync(moved, dir);
    const withDir = sendertoken.resolve('a'.repeat(64), []);
    assert.equal(enoent.because, withDir.because,
      'the no-directory refusal drifted from the no-match refusal');
  } finally {
    if (fs.existsSync(moved)) { fs.rmSync(dir, { recursive: true, force: true }); fs.renameSync(moved, dir); }
  }
});

/**
 * 🛑 BOTH RESOLVE PATHS MUST REFUSE AN EMPTY TOKEN THE SAME WAY.
 *
 * `resolve` and `resolveName` are two entry points to one question. The comment above
 * `resolveName` promises callers "work on this path exactly as they do on `resolve`",
 * and until 2026-08-27 that promise was kept by TWO string literals that happened to
 * match, with nothing enforcing it and a green suite either way.
 *
 * ⚠️ This is the SECOND half of #1170, missed by its own author one line from the fix.
 * Lower stakes than NO_MATCH, because a caller who sent nothing already knows they sent
 * nothing. It is drift between two paths that matters here, not disclosure.
 */
test('both resolve paths refuse an empty token with the SAME sentence', () => {
  const board = fleet.install([fleet.agent('pete-empty', { state: 'idle' })]);
  try {
    for (const empty of ['', '   ', null, undefined]) {
      const viaResolve = sendertoken.resolve(empty, board.roster);
      const viaName = sendertoken.resolveName(empty);
      assert.equal(viaResolve.ok, false);
      assert.equal(viaName.ok, false);
      assert.equal(
        viaResolve.because,
        viaName.because,
        `the two paths disagree for ${JSON.stringify(empty)}: `
          + `${viaResolve.because} vs ${viaName.because}`,
      );
    }
  } finally { board.restore(); }
});

/* 🛑 A FAILED MINT MUST NOT DESTROY THE TOKENS IT FAILED TO REPLACE. The fallback opens
   the token file with `O_TRUNC`, so it is EMPTY from the moment of the open. A write that
   then fails leaves nothing at all, and ENOSPC is both the realistic trigger for that
   write failing AND a realistic reason the atomic path failed in the first place.
   Measured on the code before the fix: live 3 -> 0, bytes 435 -> 0, and a token minted
   seconds earlier stopped resolving. `live()` is the duplicate-run detector this module
   exists for, so it reported zero at exactly the moment it mattered.
   ⚠️ THE PRECONDITION IS LOAD-BEARING: if the BEFORE arm does not resolve, the AFTER arm
   passing proves nothing, because a token that never resolved cannot stop resolving. */
test('#1761: a mint that fails on the fallback does not destroy the existing tokens', () => {
  const board = fleet.install([fleet.agent('nospc', { state: 'idle' })]);
  try {
    const first = sendertoken.mint('nospc');
    sendertoken.mint('nospc');
    sendertoken.mint('nospc');
    const file = path.join(sendertoken.DIR, 'nospc.json');

    assert.equal(sendertoken.live('nospc').length, 3, 'the three mints did not take');
    assert.equal(sendertoken.resolve(first.token, board.roster).ok, true,
      'the first token did not resolve BEFORE the failure, so this arm cannot fail for the right reason');
    const bytesBefore = fs.statSync(file).size;

    const realRename = fs.renameSync;
    const realWrite = fs.writeFileSync;
    fs.renameSync = () => { const e = new Error('forced'); e.code = 'EXDEV'; throw e; };
    fs.writeFileSync = function (target, ...rest) {
      /* fail only the FALLBACK's write, which is the one addressed by a numeric fd */
      if (typeof target === 'number') { const e = new Error('no space left on device'); e.code = 'ENOSPC'; throw e; }
      return realWrite.call(fs, target, ...rest);
    };
    let res;
    try { res = sendertoken.mint('nospc'); } finally {
      fs.renameSync = realRename;
      fs.writeFileSync = realWrite;
    }

    assert.equal(res.ok, false, 'the forced failure did not actually fail, so nothing was tested');
    assert.equal(sendertoken.live('nospc').length, 3,
      'a failed mint destroyed the agent\'s existing tokens, so live() reports zero runs');
    assert.equal(fs.statSync(file).size, bytesBefore,
      'the token file was left truncated by a write that failed');
    assert.equal(sendertoken.resolve(first.token, board.roster).ok, true,
      'a previously valid token stopped resolving because a LATER mint failed');
  } finally { board.restore(); }
});

/* 🛑 THE CHMOD ON THE TEMP IS BEST EFFORT, LIKE THE OTHER TWO IN THAT FUNCTION. It was
   the only one that was fatal to the atomic path, and nothing explained why. When it
   threw, the write was abandoned for the fallback and the token landed in a pre-existing
   0644 file with `ok:true` and no signal anywhere: THIS CARD'S EXACT DEFECT, reached
   through the fix for it.
   It buys nothing, which is what makes the old behaviour indefensible rather than merely
   cautious: the temp is created `flag:'wx', mode:FILE_MODE`, so it is already at most
   0600 and this chmod only ever restores owner bits a restrictive umask cleared. */
test('#1761: a chmod failure on the temp costs ZERO retries, because it is not fatal', () => {
  const file = path.join(sendertoken.DIR, 'chmod-eperm.json');
  fs.mkdirSync(sendertoken.DIR, { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, JSON.stringify({ tokens: [] }));
  fs.chmodSync(file, 0o644);
  if (!NO_POSIX_MODES) {
    assert.equal(fs.statSync(file).mode & 0o777, 0o644,
      'the loose plant did not take, so this arm would pass without the fix');
  }

  /* 🛑 COUNT THE TEMPS, DO NOT ASSERT THE MODE. An earlier version of this arm asserted
     the file ended at 0600, and it PASSED with the fix reverted, because the retry loop
     added in the same change silently covered for it: attempt 1 died on the fatal chmod,
     attempt 2 wrapped its own and succeeded. The outcome was identical and the arm could
     not tell the two apart. What the wrap actually changes is whether the FIRST attempt
     survives, so that is what this counts. */
  let temps = 0;
  const realOpen = fs.openSync;
  const realFchmod = fs.fchmodSync;
  fs.openSync = function (target, flags, ...rest) {
    if (typeof target === 'string' && target.endsWith('.tmp') && flags === 'wx') temps += 1;
    return realOpen.call(fs, target, flags, ...rest);
  };
  /* The temp is chmodded on its fd now, so the failure is planted on fchmodSync. */
  fs.fchmodSync = function () {
    const e = new Error('operation not permitted'); e.code = 'EPERM'; throw e;
  };
  let res;
  try { res = sendertoken.mint('chmod-eperm'); } finally {
    fs.openSync = realOpen;
    fs.fchmodSync = realFchmod;
  }

  assert.equal(res.ok, true, 'the mint failed outright, which is not what this arm is about');
  assert.equal(temps, 1,
    `a chmod failure on the temp abandoned attempt ${temps > 1 ? '1 and forced a retry' : 'the path'}: `
    + 'the chmod is best effort like the other two, so it must not cost an attempt');
  if (!NO_POSIX_MODES) {
    assert.equal(fs.statSync(file).mode & 0o777, 0o600,
      'the pre-existing loose file was left loose');
  }
});
/* 🛑 THE RETRY IS WHAT KEEPS AN EEXIST OFF THE DESTRUCTIVE PATH, AND IT WAS UNGUARDED.
   Disabling the loop entirely left the suite fully green, which is this branch's third
   correct-fix-with-nothing-watching-it.
   ⭐ ASSERT THE INODE, NOT THE CONTENT. Both paths end with the right tokens in the file,
   so no assertion about content can tell them apart. `rename` REPLACES the inode; the
   fallback writes in place and KEEPS it. That is the only observable difference, and it
   is exactly the property the retry exists to preserve. */
test('#1761: a planted temp is retried on a fresh name, not dropped to the fallback', () => {
  sendertoken.mint('retry-eexist');
  const file = path.join(sendertoken.DIR, 'retry-eexist.json');
  const inodeBefore = fs.statSync(file, { bigint: true }).ino;

  let planted = null;
  const realOpen = fs.openSync;
  fs.openSync = function (target, flags, ...rest) {
    if (typeof target === 'string' && target.endsWith('.tmp') && flags === 'wx' && planted === null) {
      planted = target;
      fs.writeFileSync(target, 'SOMEBODY ELSE FILE');
      /* then the REAL wx open, which the kernel refuses with EEXIST */
    }
    return realOpen.call(fs, target, flags, ...rest);
  };
  let res;
  try { res = sendertoken.mint('retry-eexist'); } finally { fs.openSync = realOpen; }

  assert.notEqual(planted, null,
    'no temp write was attempted, so this arm proves nothing');
  assert.equal(res.ok, true, 'the mint failed outright, which is not what this arm is about');
  assert.notEqual(fs.statSync(file, { bigint: true }).ino, inodeBefore,
    'an EEXIST on the temp dropped the mint onto the in-place fallback instead of retrying '
    + 'a fresh name: same inode means no rename happened, and the fallback is the path that '
    + 'destroys existing tokens when it fails');
  assert.equal(sendertoken.live('retry-eexist').length, 2,
    'the retried write lost a token');
  fs.unlinkSync(planted);
});

/* 🛑 THE PLAN SAID THIS WAS NOT GUARDABLE AND THAT WAS FALSE. It read: "Catching it
   needs observation from inside the write, and the fd is not reachable from a stub."
   THE FD IS THE FIRST ARGUMENT TO `fs.writeFileSync`, and this suite already uses exactly
   this technique for the directory mode. So the honest status of that line was never
   "hard to guard", it was "not attempted", and stating the first is what stopped anyone
   trying. A reviewer swapped the two lines and the whole suite stayed green.
   ⚠️ A two-line swap renders as a ONE-LINE git diff and reads like a comment change, so
   confirm the region with `sed -n '/fd = fs.openSync/,/} finally/p'` rather than trusting
   the diff shape. */
test('#1761: the FALLBACK tightens BEFORE the bytes land, observed from inside the write', { skip: NO_POSIX_MODES }, () => {
  const file = path.join(sendertoken.DIR, 'fb-order.json');
  fs.mkdirSync(sendertoken.DIR, { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, JSON.stringify({ tokens: [] }));
  fs.chmodSync(file, 0o644);
  assert.equal(fs.statSync(file).mode & 0o777, 0o644,
    'the loose plant did not take, so this arm would pass without the fix');

  let observed = null;
  const realRename = fs.renameSync;
  const realWrite = fs.writeFileSync;
  fs.renameSync = () => { const e = new Error('forced'); e.code = 'EXDEV'; throw e; };
  fs.writeFileSync = function (target, data, opts) {
    if (typeof target === 'number' && observed === null) observed = fs.fstatSync(target).mode & 0o777;
    return realWrite.call(fs, target, data, opts);
  };
  try { sendertoken.mint('fb-order'); } finally {
    fs.renameSync = realRename;
    fs.writeFileSync = realWrite;
  }

  assert.notEqual(observed, null,
    'the fallback never wrote through an fd, so this arm proves nothing');
  assert.equal(observed, 0o600,
    `the token bytes landed while the file was still ${observed === null ? 'unknown' : '0' + observed.toString(8)}: `
    + 'the fallback chmodded AFTER the write, which is the exact defect this card exists for');
});

// ── #1782: the per-session lock around mint/retire ─────────────────────────
const nodeCP = require('node:child_process');
const stStore = require('./store');
const senderDir = () => path.join(stStore.ROOT, 'sendertokens');
const lockPathFor = (name) => path.join(senderDir(), stStore.safeKey(name) + '.json.lock');
/* Plant a lock directory. `ageMs` back-dates its mtime so a test can make it look
   stale (older than LOCK_STALE_MS) without waiting; `withOwner` false models a
   crash between mkdir and the owner write. */
const plantLock = (name, { ageMs = 0, withOwner = true } = {}) => {
  fs.mkdirSync(senderDir(), { recursive: true });
  const lp = lockPathFor(name);
  fs.mkdirSync(lp, { recursive: true });
  if (withOwner) fs.writeFileSync(path.join(lp, 'owner'), 'someone.' + Date.now());
  if (ageMs > 0) { const t = new Date(Date.now() - ageMs); fs.utimesSync(lp, t, t); }
  return lp;
};
const withShortDeadline = (fn) => {
  const prev = process.env.AGENT_WORKFORCE_LOCK_MS;
  process.env.AGENT_WORKFORCE_LOCK_MS = '80';
  try { return fn(); }
  finally { if (prev === undefined) delete process.env.AGENT_WORKFORCE_LOCK_MS; else process.env.AGENT_WORKFORCE_LOCK_MS = prev; }
};

test('#1782: mint FAILS SAFE and leaves the store unchanged while a FRESH lock is held', () => {
  /* 🛑 THE CORE ARM. With a fresh (not stale) lock present, mint must NOT
     read-modify-write; it must fail and leave the existing tokens exactly as they
     were, rather than build a write from a stale read. Revert the withSessionLock
     wrapping in mint and this reddens: mint writes despite the held lock. */
  withShortDeadline(() => {
    const A = sendertoken.mint('lock-live');
    assert.equal(A.ok, true);
    assert.equal(sendertoken.live('lock-live').length, 1);
    plantLock('lock-live');                              // fresh, so not stealable
    try {
      const B = sendertoken.mint('lock-live');
      assert.equal(B.ok, false, 'mint proceeded while a fresh lock was held');
      assert.match(B.because, /ELOCKBUSY/, 'the busy reason did not carry the lock code');
      const held = sendertoken.live('lock-live');
      assert.equal(held.length, 1, 'the store changed under a held lock: a concurrent write path is open');
      assert.equal(held[0], A.instance, 'the surviving token is not the one that was there');
    } finally { try { fs.rmSync(lockPathFor('lock-live'), { recursive: true, force: true, maxRetries: 5 }); } catch { /* */ } }
  });
});

test('#1782: mint STEALS a STALE (old-mtime) lock and succeeds', () => {
  /* A lock older than LOCK_STALE_MS is debris from a crashed holder. It must not
     wedge future mints. Revert the staleness/rename-steal branch and this reddens:
     mint waits to the deadline and returns ELOCKBUSY instead of ok. */
  plantLock('lock-stale', { ageMs: 15000 });            // 15s > LOCK_STALE_MS
  const r = sendertoken.mint('lock-stale');
  assert.equal(r.ok, true, 'a stale lock was not stolen, so mint could not proceed');
  assert.equal(sendertoken.live('lock-stale').length, 1, 'the token was not written after stealing the stale lock');
  assert.equal(fs.existsSync(lockPathFor('lock-stale')), false, 'the stale lock dir was not released');
});

test('#1782: mint steals a stale OWNER-LESS lock (crash BETWEEN mkdir and owner-write)', () => {
  /* 🛑 THE WEDGE FINDING. A crash after mkdir but before the owner file is written
     leaves an owner-less lock that no liveness check could ever break. Age-based
     staleness collects it. Without the age fallback this deadlocks the session
     forever. */
  plantLock('lock-noowner', { ageMs: 15000, withOwner: false });
  const r = sendertoken.mint('lock-noowner');
  assert.equal(r.ok, true, 'an owner-less stale lock wedged mint - the crash-between-mkdir-and-owner case');
  assert.equal(sendertoken.live('lock-noowner').length, 1);
  assert.equal(fs.existsSync(lockPathFor('lock-noowner')), false, 'the owner-less lock dir was not released');
});

test('#1782: mint RELEASES the lock on success (no leak)', () => {
  const r = sendertoken.mint('lock-release');
  assert.equal(r.ok, true);
  assert.equal(fs.existsSync(lockPathFor('lock-release')), false, 'the lock dir leaked after a successful mint');
});

test('#1782: retire is serialized on the SAME lock (fails safe under a fresh held lock)', () => {
  withShortDeadline(() => {
    const A = sendertoken.mint('lock-retire');
    plantLock('lock-retire');
    try {
      const r = sendertoken.retire('lock-retire', A.instance);
      assert.equal(r.ok, false, 'retire proceeded while a fresh lock was held');
      assert.match(r.because, /ELOCKBUSY/, 'retire dropped the lock code');
      assert.equal(sendertoken.live('lock-retire').length, 1, 'retire changed the store under a held lock');
    } finally { try { fs.rmSync(lockPathFor('lock-retire'), { recursive: true, force: true, maxRetries: 5 }); } catch { /* */ } }
  });
});

test('#1782: revoke is serialized on the SAME lock (fails safe under a fresh held lock)', () => {
  /* create.js uses revoke as the new-agent security gate; a straggler mint racing
     it must not resurrect a token. Under the lock, a held lock makes revoke wait /
     fail rather than race the mint. */
  withShortDeadline(() => {
    sendertoken.mint('lock-revoke');
    plantLock('lock-revoke');
    try {
      const r = sendertoken.revoke('lock-revoke');
      assert.equal(r.ok, false, 'revoke proceeded while a fresh lock was held - it is not serialized against mint');
      assert.match(r.because, /ELOCKBUSY/, 'revoke dropped the lock code');
    } finally { try { fs.rmSync(lockPathFor('lock-revoke'), { recursive: true, force: true, maxRetries: 5 }); } catch { /* */ } }
  });
});

test('#1782: a restrictive umask does NOT wedge the session (the lock dir stays owner-writable)', () => {
  /* 🛑 THE WEDGE THE POST-mkdir chmod GUARDS, tested on purpose rather than by a
     teardown crash. `mkdirSync` takes the umask, so under 0o600 the lock dir lands
     without owner write. Without the chmod: the owner file cannot be written,
     `marked` is false, the release is SKIPPED, and the lock dir is LEFT - op B
     below then finds a fresh (not stale) leftover lock and fails ELOCKBUSY, the
     session WEDGED. The chmod 0o700 after mkdir restores our access, so op B
     succeeds. Revert the chmod and op B reddens BY NAME.
     ⚠️ Seed the store dir under the NORMAL umask first (op 0), so this tests the
     LOCK's umask handling and not secureDir's first-time restrictive parent
     creation, which fails EACCES for an unrelated reason. */
  withShortDeadline(() => {
    const seed = sendertoken.mint('umask-wedge');       // op 0, normal umask: creates DIR + a token
    assert.equal(seed.ok, true, 'the seed mint failed');
    const old = process.umask(0o600);
    try {
      const A = sendertoken.mint('umask-wedge');        // op A under 0o600: without chmod, LEAVES the lock
      assert.equal(A.ok, true, 'op A under a restrictive umask failed for a reason other than the lock');
      const B = sendertoken.mint('umask-wedge');        // op B under 0o600: WEDGED if op A left the lock
      assert.equal(B.ok, true, 'op B was WEDGED by a lock the restrictive umask left un-releasable - the chmod is missing');
      assert.equal(sendertoken.live('umask-wedge').length, 3, 'all three launches should be recorded');
      assert.equal(fs.existsSync(lockPathFor('umask-wedge')), false, 'a lock dir was left under a restrictive umask');
    } finally {
      process.umask(old);
      try { fs.rmSync(lockPathFor('umask-wedge'), { recursive: true, force: true, maxRetries: 5 }); } catch { /* */ }
    }
  });
});

test('kosmos#9427: a mint whose lock could not be attempted says the error code', () => {
  const real = fs.mkdirSync;
  fs.mkdirSync = (p, ...rest) => {
    if (!String(p).endsWith('.lock')) return real(p, ...rest);
    const e = new Error('stubbed'); e.code = 'ENOSPC'; throw e;
  };
  let r;
  try { r = sendertoken.mint('lock-code'); } finally { fs.mkdirSync = real; }
  assert.deepEqual(r, { ok: false, because: 'we could not get exclusive access to that agent\'s tokens (ENOSPC)' });
  assert.equal(sendertoken.mint('lock-code').ok, true, 'CONTROL: with the real mkdir the same mint works');
});

test('#1782: N CONCURRENT PROCESSES minting the same agent lose NO token', async () => {
  /* 🛑 THE DEFECT REPRODUCED ACROSS REAL PROCESSES - the case the card said had
     not been measured. Without the lock, interleaved read-modify-writes drop
     tokens and live().length < N. With it, every process's token survives. */
  const N = 12;
  const session = 'lock-concurrent';
  const mod = require.resolve('./sendertoken');
  const env = { ...process.env, AGENT_WORKFORCE_LOCK_MS: '5000' };
  /* #3686: each child REPORTS its result. A mint that waits out the lock refuses
     safely (ELOCKBUSY) and writes nothing; that is contention on a busy machine,
     not the lost update #1782 fixed. Counting only exits made the two look alike:
     a refused child exited 0, so a loaded run read "12 minted, 7 stored" as a lost
     token. Exit 3 = refused busy; anything else non-zero is a real failure. */
  /* kosmos#9427: each child also PRINTS what mint answered (its `because`) or what it threw, so a real failure says
     why. On the Windows runner a child exited 1 under load, and the red named no reason, because stdio was ignored.
     exitCode, not process.exit(): a pipe write is asynchronous on macOS, and the answer is the line a forced exit drops.
     An unref'd timer bounds the wait, should anything mint loads ever keep the event loop open. */
  const script = `setTimeout(() => process.exit(process.exitCode), 2000).unref();
    let r; let answer; let code;
    try {
      r = require(${JSON.stringify(mod)}).mint(${JSON.stringify(session)});
      answer = { ok: !!(r && r.ok), because: r && r.because ? String(r.because) : null };
      code = r && r.ok ? 0 : (r && /ELOCKBUSY/.test(String(r.because)) ? 3 : 1);
    } catch (e) {
      answer = { threw: String((e && e.code) || ''), message: String((e && e.message) || e), at: String((e && e.stack) || '').split('\\n')[1] || null };
      code = 1;
    }
    process.stdout.write(JSON.stringify(answer));
    process.exitCode = code;`;
  const codes = await Promise.all(Array.from({ length: N }, () => new Promise((resolve, reject) => {
    const c = nodeCP.spawn(process.execPath, ['-e', script], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; let err = '';
    c.stdout.setEncoding('utf8'); c.stderr.setEncoding('utf8');
    c.stdout.on('data', (d) => { out += d; });
    c.stderr.on('data', (d) => { err += d; });
    c.on('close', (code, signal) => (code === 0 || code === 3 ? resolve(code)
      : reject(new Error(`child mint exited ${code === null ? 'by signal ' + signal : code}: ${out.trim().slice(0, 400) || '(no answer printed)'}${err.trim() ? ' | stderr: ' + err.trim().slice(0, 400) : ''}`))));
    c.on('error', reject);
  })));
  const minted = codes.filter((c) => c === 0).length;
  const busy = N - minted;
  /* Fewer than two landing means the run exercised almost nothing. A working lock
     always lets the first launch in, so ONE mint and N-1 refusals points at a lock
     that was never released, not at load. */
  assert.ok(minted >= 2, minted === 1 && busy === N - 1
    ? `only the first of ${N} launches got the lock and every other one was refused busy: the lock may not be released`
    : `only ${minted} of ${N} launches got the lock (${busy} refused busy): the machine was too loaded to exercise it, rerun alone`);
  /* 🛑 THE DEFECT: every mint that SAID ok must be in the store. Fewer = a lost token. */
  assert.equal(sendertoken.live(session).length, minted,
    `${minted} launches reported a token (${busy} refused busy) but the store holds ${sendertoken.live(session).length}: a token was lost`);
});

test('#4530: retireLauncher with untagged also drops tokens with no launcher, and never another launcher\'s', () => {
  const board = fleet.install([fleet.agent('sweptold', { state: 'idle' })]);
  try {
    const old = sendertoken.mint('sweptold');   // every Mac launch before #4530 minted like this
    const remote = sendertoken.mint('sweptold', { launcher: 'remote' });
    const twin = sendertoken.mint('sweptold', { launcher: 'supervisor:sweptold-discord' });
    const mine = sendertoken.mint('sweptold', { launcher: 'supervisor:sweptold' });
    assert.deepEqual(sendertoken.retireLauncher('sweptold', 'supervisor:sweptold', mine.instance, { untagged: true }), { ok: true, retired: 1 });
    assert.equal(sendertoken.resolve(old.token, board.roster).ok, false, 'an untagged (pre-#4530) token survived an untagged sweep');
    for (const [t, what] of [[remote, 'a remote agent\'s'], [twin, 'the twin\'s'], [mine, 'the kept run\'s']]) {
      assert.equal(sendertoken.resolve(t.token, board.roster).ok, true, `${what} token was retired`);
    }
    // CONTROL: without the option an untagged token is kept, as Kano's arm above says.
    const old2 = sendertoken.mint('sweptold');
    assert.deepEqual(sendertoken.retireLauncher('sweptold', 'supervisor:sweptold', mine.instance), { ok: true, retired: 0 });
    assert.equal(sendertoken.resolve(old2.token, board.roster).ok, true);
  } finally { board.restore(); }
});

test('#4530: the remote-agent route mints tagged remote, so a Mac sweep of untagged tokens cannot reach it', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const at = src.indexOf("pathname === '/api/agent-token'");
  assert.ok(at > 0, 'the /api/agent-token route moved; re-anchor this pin');
  const route = src.slice(at, src.indexOf('sendJson(res, 200, { issued: true', at));
  assert.match(route, /sendertoken\.mint\(name, \{ launcher: 'remote' \}\)/, 'remote-agent tokens must be tagged remote');
});
