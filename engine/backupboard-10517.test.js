'use strict';
/**
 * kosmos#10517 slice 1: the board's rooms and direct messages are in a backup, and come back on a second computer.
 *
 * Computer A's board is made by the board's own modules in a child process (a room through projects.create, a post
 * through the real room path with a stub typer, a direct message, a room attachment), and A's data root also holds the
 * files a backup must never take. A real snapshot is taken of the roots backuptick.rootsFor builds from A, and restored
 * here (computer B) through the real fetcher, run, sink and finish (engine/personalrestore.js; only Kosmos+ and the
 * store are stand-ins, as in personalrestore-7404.test.js). A second child, started in the restored Kosmos's own roots,
 * then reads the rooms back through the same modules the board reads them with.
 *
 * Controls: the same backup without the `board` root brings no room back (so the reader can see an absence); every
 * credential planted in A's data root is absent from the restored Kosmos; and a snapshot that plants a credential
 * under `board/` has it held back, never written where the board reads it.
 *
 *   node --test engine/backupboard-10517.test.js
 */
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#4273)
const test = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-board-10517-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.HOME = SANDBOX;
fs.mkdirSync(process.env.AGENT_WORKFORCE_DATA, { recursive: true });
const backupkeys = require('./backupkeys');
const fmt = require('./backupformat');
const memberkeys = require('./backupmemberkey');
const snap = require('./backupsnapshot');
const worlds = require('./worlds');
const pk = require('./personalbackupkey');
const pr = require('./personalrestore');
const tick = require('./backuptick');
const board = require('./backupboard');
const restoreworld = require('./restoreworld');

const ENGINE = __dirname;
const NOW = Date.parse('2026-12-08T12:00:00Z');
const GRANTED = Math.floor(NOW / 1000);
const PERIOD = snap.periodOf(NOW);
const SNAP_ID = '20261208T115500Z-0a1b2c3d';
const b64 = (b) => Buffer.from(b).toString('base64url');
// A token-shaped value, built in two halves so the repository never holds it whole (push protection).
const TOKEN = 'ghp_' + 'Zq8vT2mLp4Rx9Kc1Nw7Hy3Bd6Fg0Js5Ua2Ve';
const SECRETS = ['board.token', 'remote.json', 'sendertokens/ann', 'backupkeys/porg.json', 'service-keys.json', 'federation.json'];

/* Runs `code` in a child whose board roots are `roots` (AGENT_WORKFORCE_DATA, _WORKERS, _PROJECTS), and returns what it
   prints as JSON. A child, because store.ROOT is fixed when a module is first required. */
function inBoard(roots, code) {
  const env = { PATH: process.env.PATH, HOME: roots.HOME || SANDBOX, ...roots,
    AGENT_WORKFORCE_CLAUDE_CONFIG: path.join(roots.AGENT_WORKFORCE_DATA, 'claude.json'),
    AGENT_WORKFORCE_LAUNCH: path.join(roots.AGENT_WORKFORCE_DATA, 'launch'),
    AGENT_WORKFORCE_CLAUDE_BIN: '/nonexistent/claude' };
  const out = childProcess.execFileSync(process.execPath, ['-e', `const E=${JSON.stringify(ENGINE)};(async()=>{${code}})().then((r)=>process.stdout.write('\\n@@'+JSON.stringify(r)),(e)=>{process.stdout.write('\\n@@'+JSON.stringify({error:String(e&&e.stack||e)}));})`], { env, encoding: 'utf8', timeout: 60000 });
  const r = JSON.parse(out.slice(out.lastIndexOf('\n@@') + 3));
  if (r && r.error) throw new Error('child: ' + r.error);
  return r;
}

/* Computer A: a room with a post, a direct message and an attachment, made by the board's own modules; and the
   credentials a backup must never take, beside them. */
function makeA({ posts = 0 } = {}) {
  const home = fs.mkdtempSync(path.join(SANDBOX, 'a-'));
  const roots = { HOME: home, AGENT_WORKFORCE_DATA: path.join(home, 'data'), AGENT_WORKFORCE_WORKERS: path.join(home, 'workers'), AGENT_WORKFORCE_PROJECTS: path.join(home, 'Projects') };
  for (const d of Object.values(roots)) fs.mkdirSync(d, { recursive: true });
  fs.mkdirSync(path.join(roots.AGENT_WORKFORCE_WORKERS, 'ann'), { recursive: true });
  fs.writeFileSync(path.join(roots.AGENT_WORKFORCE_WORKERS, 'ann', 'notes.md'), 'ann\'s work\n');
  const made = inBoard(roots, `
    const store = require(E + '/store'), projects = require(E + '/projects'), messages = require(E + '/messages');
    const chat = require(E + '/chat'), attachments = require(E + '/attachments'), fleet = require(E + '/../test-support/fleet');
    const room = projects.create({ name: 'Spring Catalogue', agents: ['ann'] });
    const b = fleet.install([fleet.agent('ann', { state: 'idle' })]);
    try {
      const typer = () => ({ state: chat.DELIVERY.PLACED, because: null });
      const say = async (text) => {
        const sent = await messages._sendPostWithDelivery({ operator: true, project: room.id, text }, b.agents, ['ann'], typer, true);
        if (sent.state === chat.DELIVERY.COULD_NOT) throw new Error('the post was not kept: ' + JSON.stringify(sent));
      };
      await say('The proofs go to the printer on Friday.');
      for (let i = 0; i < ${posts}; i++) await say('Catalogue note ' + i + ': ' + 'the paper stock and the binding, again. '.repeat(4));
      await say('The printer login is ' + ${JSON.stringify(TOKEN)} + ', keep it here.');
    } finally { b.restore(); }
    chat.appendMessage(chat.DIRECT, 'ann', { text: 'Can you send me the cover sizes?', at: '2026-12-08T11:00:00.000Z' });
    chat.appendMessage(chat.DIRECT, 'ann', { text: 'Six by nine, bleed included.', from: 'ann', at: '2026-12-08T11:01:00.000Z' });
    const att = attachments.save('project', room.id, { name: 'cover.txt', type: 'text/plain', bytes: Buffer.from('the cover, version 3') });
    return { root: store.ROOT, room: room.id, folder: projects.get(room.id).folder, attachment: att.id };`);
  for (const s of SECRETS) {
    const p = path.join(made.root, ...s.split('/'));
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, 'SECRET-' + s);
  }
  return { roots, ...made };
}

/* What inputsHere does for a backup whose words name the rooms: the origin recorded, then the root built. */
function boardOf(a, groups) {
  board.writeOrigin(a.root, a.roots.AGENT_WORKFORCE_PROJECTS);
  return board.rootFor(a.root, groups);
}

/* A real snapshot of A's roots as rootsFor builds them, and a Kosmos+ and a store that answer for it (the pattern of
   personalrestore-7404.test.js). withBoard false: the control, the backup as it was before #10517. */
let seq = 0;
async function backUp(a, { withBoard = true, maxText, fsDep, groups } = {}) {
  seq += 1;
  const pair = { org: 'borg' + seq, member: 'bacct' + seq };
  const member = backupkeys.newMemberKey();
  memberkeys.writeKeys(pair.org, pair.member, { 1: { sk: member.sk, pk: member.pk, registered: true } });
  const built = tick.rootsFor({ workersDir: a.roots.AGENT_WORKFORCE_WORKERS, projectsDir: a.roots.AGENT_WORKFORCE_PROJECTS, agents: [], projects: [],
    protect: [a.root], board: withBoard ? boardOf(a, groups) : null });
  const nk = crypto.randomBytes(32), dev = crypto.generateKeyPairSync('ed25519');
  const ctx = { ...pair, epoch: '1', period: PERIOD, snapshot: SNAP_ID };
  const objects = new Map(), sealed = new Map();   // sealed: chunk name -> object, to read what left the computer
  let n = 0, mkey = null;
  const r = await snap.takeSnapshot({ roots: built.roots, memberPk: member.pk, namingKey: nk, namingKeyId: backupkeys.namingKeyId(nk), deviceKey: dev.privateKey, ctx, proofKey: fmt.memberProofKey(member.sk) }, {
    now: () => NOW,
    ...(maxText ? { maxText } : {}),
    ...(fsDep ? { fs: fsDep } : {}),
    uploadChunks: async (d, batch) => {
      const keys = new Map(), lockedUntil = new Map();
      for (const { name, object } of batch) { sealed.set(name, Buffer.from(object)); n += 1; const k = `${pair.org}/${pair.member}/1/${PERIOD}/${String(n).padStart(64, '0')}`; objects.set(k, Buffer.from(object)); keys.set(name, k); lockedUntil.set(name, NOW + 40 * 86400000); }
      return { ok: true, keys, lockedUntil, bucket: 'bucket/' };
    },
    uploadManifest: async (d, bytes) => { mkey = `${pair.org}/${pair.member}/1/${PERIOD}/${'f'.repeat(64)}`; objects.set(mkey, Buffer.from(bytes)); return { ok: true, key: mkey, lockedUntilMs: NOW + 40 * 86400000 }; },
  });
  assert.equal(r.ok, true, r.because);
  const bytes = objects.get(mkey);
  const row = { key: mkey, period: PERIOD, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), size: bytes.length, granted_at: GRANTED, snapshot: SNAP_ID, readable: true };
  const url = (k) => `https://store.example/bucket/${k}?sig=x`;
  const macRequest = async (m, route, body) => {
    if (route === pk.MINE_ROUTE) return { ok: true, data: { ...pair, keys: [{ epoch: 1, member_public: b64(member.pk), wrap: b64(Buffer.from('w')), recovery_public: b64(Buffer.alloc(32, 1)), recovery_tag: 'ab'.repeat(32) }] } };
    if (route === '/v1/org/backup/mine/manifests') return { ok: true, data: { member: pair.member, epoch: 1, more: false, manifests: [row] } };
    if (route === '/v1/org/backup/mine/read') return { ok: true, data: { member: pair.member, epoch: 1, expires_at: GRANTED + 300, manifest: { key: row.key, sha256: row.sha256, size: row.size, snapshot: SNAP_ID, url: url(row.key) }, objects: body.keys.map((k) => ({ key: k, url: url(k) })) } };
    throw new Error('unexpected route ' + route);
  };
  const fetch = async (u) => {
    const k = decodeURIComponent(new URL(u).pathname).slice('/bucket/'.length);
    const b = objects.get(k);
    return b ? new Response(b, { status: 200 }) : new Response('', { status: 404 });
  };
  const personalbackup = { restoreRecord: () => ({ state: 'on', rec: { org: { id: pair.org }, world: 'w' } }) };
  // What left the computer, opened as restore opens it.
  const stored = () => [...sealed].map(([name, object]) => fmt.openVerifiedChunk(member.sk, nk, name, object)).filter(Boolean).map((b) => b.toString('utf8'));
  return { built, row, stored, opts: { macRequest, fetch, personalbackup, base: worlds.baseRoot(process.env), maxTotalBytes: 2 ** 30 } };
}

/* Computer B: the snapshot restored into a new Kosmos, and that Kosmos's rooms read back by the board's own modules. */
async function restoreOnB(b, a, extra = {}) {
  const r = await pr.restoreFiles({ key: b.row.key }, { ...b.opts, memberName: 'Ann', ...extra });
  assert.equal(r.ok, true, JSON.stringify(r));
  const base = worlds.baseRoot(process.env);
  const roots = worlds.envOverridesFor(base, r.world);
  const dataDir = path.join(roots.AGENT_WORKFORCE_DATA, 'Kosmos');
  const seen = inBoard(roots, `
    const store = require(E + '/store'), projects = require(E + '/projects'), messages = require(E + '/messages');
    const chat = require(E + '/chat'), attachments = require(E + '/attachments'), fs = require('node:fs');
    const room = projects.readAll().find((p) => p.id === ${JSON.stringify(a.room)});
    const posts = messages.readLog().filter((m) => m.project === ${JSON.stringify(a.room)}).map((m) => m.text);
    let log = ''; try { log = fs.readFileSync(store.ROOT + '/messages.jsonl', 'utf8'); } catch {}
    const dm = (chat.readThread(chat.DIRECT, 'ann') || {}).messages || [];
    const att = attachments.read(${JSON.stringify(a.attachment)});
    return { root: store.ROOT, setUp: require(E + '/firstrun').seen(), room: room ? { name: room.name, folder: room.folder, folderThere: fs.existsSync(room.folder) } : null,
      posts, dm: dm.map((m) => m.text), attachment: att ? fs.readFileSync(att.file, 'utf8') : null, logHasToken: log.includes(${JSON.stringify(TOKEN)}) };`);
  return { r, roots, dataDir, seen };
}

test('a room, its post, a direct message and an attachment come back on a second computer, and no credential does', async () => {
  const a = makeA();
  const b = await backUp(a);
  const named = b.built.roots.find((x) => x.name === 'board');
  assert.ok(named, 'premise: rootsFor gave a board root: ' + JSON.stringify(b.built));
  for (const s of SECRETS) assert.ok(!named.only.includes(s), `${s} was chosen for the backup`);
  assert.ok(named.only.includes('projects.json') && named.only.includes('messages.jsonl') && named.only.includes(board.ORIGIN), JSON.stringify(named.only));
  assert.equal(b.built.roots[b.built.roots.length - 1].name, 'board', 'the rooms are the LAST optional root, so they can never push the projects out of a week\'s budget');
  const { r, roots, dataDir, seen } = await restoreOnB(b, a);
  assert.equal(seen.root, dataDir, 'premise: the reader read the restored Kosmos, not computer A');
  assert.ok(r.board && r.board.restored > 0 && r.board.left === 0 && r.board.roomsRepointed === 1 && r.board.roomsMissingFolder === 0, JSON.stringify(r.board));
  assert.equal(seen.logHasToken, false, 'the token in a post was restored as it was');
  assert.ok(seen.posts.some((t) => t.startsWith('The printer login is ')), 'the post holding the token did not come back (redacted)');
  assert.equal(fs.existsSync(path.join(dataDir, board.ORIGIN)), false, 'computer A\'s origin record was left in the new Kosmos');
  assert.ok(!(r.kept || []).includes('board'), 'something of the rooms was left behind in the restore folder: ' + JSON.stringify(r.kept));
  assert.equal(seen.room && seen.room.name, 'Spring Catalogue');
  assert.equal(seen.setUp.done, false, 'kosmos#11281: with no settings back, the welcome still asks who the person is');
  assert.deepEqual(seen.posts.filter((t) => t.startsWith('The proofs')), ['The proofs go to the printer on Friday.']);
  assert.deepEqual(seen.dm, ['Can you send me the cover sizes?', 'Six by nine, bleed included.']);
  assert.equal(seen.attachment, 'the cover, version 3');
  // The room's folder is its restored copy, not computer A's path.
  assert.equal(seen.room.folder, path.join(roots.AGENT_WORKFORCE_PROJECTS, path.basename(a.folder)));
  assert.equal(seen.room.folderThere, true);
  for (const s of SECRETS) assert.equal(fs.existsSync(path.join(dataDir, ...s.split('/'))), false, `${s} came back`);
});

test('control: the same backup without the board root brings the agents\' work back and no room', async () => {
  const a = makeA();
  const b = await backUp(a, { withBoard: false });
  const { r, seen } = await restoreOnB(b, a);
  assert.equal(r.board, undefined);
  assert.equal(seen.room, null, 'a room came back with no board root: the first test could not have failed');
  assert.equal(seen.setUp.done, false, 'kosmos#11281: with no rooms the welcome still shows: it makes the Getting started room');
  assert.deepEqual(seen.posts, []);
  assert.deepEqual(seen.dm, []);
  assert.equal(seen.attachment, null);
});

test('the restore checks every path again: a credential planted under board/ is held back, never written', () => {
  const world = fs.mkdtempSync(path.join(SANDBOX, 'w-'));
  const restoreDir = path.join(world, 'restored'), dataDir = path.join(world, 'Kosmos'), projectsDir = path.join(world, 'projects');
  for (const d of [restoreDir, dataDir, projectsDir]) fs.mkdirSync(d, { recursive: true });
  const put = (rel, text) => { const p = path.join(restoreDir, 'board', ...rel.split('/')); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
  put('projects.json', '[]');
  put('messages.jsonl', '{}\n');
  put('chats/direct..ann.json', '{}');
  put('board.token', 'planted');
  put('remote/keys.json', 'planted');
  put('attachments/secret.bin', 'planted');   // attachments/ itself is not on the list, only its two folders
  const got = restoreworld.finishBoard(restoreDir, dataDir, projectsDir);
  assert.deepEqual(got, { restored: 3, left: 3, roomsRepointed: 0, roomsMissingFolder: 0 });
  assert.equal(fs.readFileSync(path.join(dataDir, 'messages.jsonl'), 'utf8'), '{}\n');
  assert.ok(fs.existsSync(path.join(dataDir, 'chats', 'direct..ann.json')));
  for (const rel of ['board.token', 'remote/keys.json', 'attachments/secret.bin']) {
    assert.equal(fs.existsSync(path.join(dataDir, ...rel.split('/'))), false, `${rel} was written where the board reads it`);
    assert.ok(fs.existsSync(path.join(restoreDir, 'board', ...rel.split('/'))), `${rel} should stay in the restore folder, shown as kept`);
  }
});

test('a Kosmos that already has rooms keeps them: the restored ones are not put over them', () => {
  const world = fs.mkdtempSync(path.join(SANDBOX, 'w-'));
  const restoreDir = path.join(world, 'restored'), dataDir = path.join(world, 'Kosmos');
  fs.mkdirSync(path.join(restoreDir, 'board'), { recursive: true });
  fs.mkdirSync(dataDir);
  fs.writeFileSync(path.join(restoreDir, 'board', 'projects.json'), '[]');
  fs.writeFileSync(path.join(dataDir, 'projects.json'), '[{"id":"mine"}]');
  const got = restoreworld.finishBoard(restoreDir, dataDir, null);
  assert.equal(got.restored, 0);
  assert.match(got.because, /already has rooms/);
  assert.equal(fs.readFileSync(path.join(dataDir, 'projects.json'), 'utf8'), '[{"id":"mine"}]');
});

test('the allowlist: content in, every other name out, and no way out of the root', () => {
  for (const rel of ['projects.json', 'messages.jsonl', 'chats/direct..ann.json', 'task-chats/p.task-1.jsonl', 'attachments/project/p/0123/file.png', 'attachments/agent/ann/x', 'settings.json', 'you.json', 'you-avatar/picture.png']) {
    assert.equal(board.allowed(rel), true, rel);
  }
  // Slice 2's never-covered list: permissions, the community and marketplace switches, this computer's own state.
  for (const rel of ['agent-permission-settings.json', 'community.json', 'community-industry.json', 'marketplace.json', 'keepawake.json',
    'first-run.json', 'autoupdate.json', 'instruction-adds.json', 'you-avatar', 'profiles/ann.json', 'org-consent.json']) {
    assert.equal(board.allowed(rel), false, rel);
  }
  for (const rel of ['board.token', 'remote.json', 'federation.json', 'backupkeys/x', 'chats', 'attachments/x', 'chats/../board.token', '/etc/passwd', 'chats\\x', '', 'codex-homes/a/sessions/x.jsonl']) {
    assert.equal(board.allowed(rel), false, rel);
  }
});

test('a link in the data root is never followed', () => {
  const root = fs.mkdtempSync(path.join(SANDBOX, 'l-'));
  const outside = fs.mkdtempSync(path.join(SANDBOX, 'o-'));
  fs.writeFileSync(path.join(outside, 'secret'), 'x');
  fs.mkdirSync(path.join(root, 'chats'));
  fs.writeFileSync(path.join(root, 'chats', 'direct..ann.json'), '{}');
  fs.symlinkSync(path.join(outside, 'secret'), path.join(root, 'chats', 'link.json'));
  fs.symlinkSync(outside, path.join(root, 'task-chats'));
  fs.symlinkSync(path.join(outside, 'secret'), path.join(root, 'messages.jsonl'));
  assert.deepEqual(board.rootFor(root).only, ['chats/direct..ann.json']);
});

test('the board root may hold an agent\'s runtime transcripts, and a root naming a file inside one still conflicts', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(SANDBOX, 'n-')));
  const work = fs.mkdtempSync(path.join(SANDBOX, 'nw-'));
  fs.writeFileSync(path.join(work, 'a.md'), 'a');
  fs.writeFileSync(path.join(root, 'messages.jsonl'), '{}\n');
  const sess = path.join(root, 'codex-homes', 'k', 'sessions');
  fs.mkdirSync(sess, { recursive: true });
  fs.writeFileSync(path.join(sess, 'r.jsonl'), '{}');
  let keyN = 0;
  const plan = async (boardOnly) => {
    const member = backupkeys.newMemberKey(), nk = crypto.randomBytes(32), dev = crypto.generateKeyPairSync('ed25519');
    const roots = [{ name: 'workers', path: work }, { name: 'board', path: root, optional: true, only: boardOnly },
      { name: 'sessions/ann/codex-runtime', path: sess, optional: true, only: ['r.jsonl'] }];
    const r = await snap.takeSnapshot({ roots, memberPk: member.pk, namingKey: nk, namingKeyId: backupkeys.namingKeyId(nk), deviceKey: dev.privateKey,
      ctx: { org: 'o', member: 'm', epoch: '1', period: PERIOD, snapshot: SNAP_ID } }, {
      now: () => NOW,
      uploadChunks: async (d, batch) => ({ ok: true, keys: new Map(batch.map((x) => [x.name, `o/m/1/${PERIOD}/${String(++keyN).padStart(64, '0')}`])), lockedUntil: new Map(batch.map((x) => [x.name, NOW + 40 * 86400000])), bucket: 'b/' }),
      uploadManifest: async () => ({ ok: true, key: `o/m/1/${PERIOD}/${'f'.repeat(64)}`, lockedUntilMs: NOW + 40 * 86400000 }),
    });
    assert.equal(r.ok, true, r.because);
    return { files: r.files, left: (r.skippedList || []).map((x) => x.path) };
  };
  const clean = await plan(['messages.jsonl']);
  assert.deepEqual(clean, { files: 3, left: [] }, 'both roots kept: the work, the board\'s messages and the runtime transcript');
  const twice = await plan(['messages.jsonl', 'codex-homes/k/sessions/r.jsonl']);
  assert.deepEqual(twice.left.sort(), ['board', 'sessions/ann/codex-runtime'], 'a board root naming a transcript inside the runtime root was not left out');
  assert.equal(twice.files, 1);
});

test('rootsFor takes only allowlisted names from the board root it is given, however that list was made', () => {
  const work = fs.mkdtempSync(path.join(SANDBOX, 'rw-'));
  const data = fs.mkdtempSync(path.join(SANDBOX, 'rd-'));
  const got = tick.rootsFor({ workersDir: work, agents: [], projects: [], protect: [data],
    board: { name: 'board', path: data, only: ['messages.jsonl', 'board.token', 'backupkeys/x.json'] } });
  assert.deepEqual(got.roots.find((r) => r.name === 'board').only, ['messages.jsonl']);
  const none = tick.rootsFor({ workersDir: work, agents: [], projects: [], protect: [data], board: { name: 'board', path: data, only: ['board.token'] } });
  assert.equal(none.roots.some((r) => r.name === 'board'), false);
  const renamed = tick.rootsFor({ workersDir: work, agents: [], projects: [], protect: [data], board: { name: 'workers2', path: data, only: ['messages.jsonl'] } });
  assert.equal(renamed.roots.some((r) => r.path === data), false, 'a root under another name took the data root');
});

test('a room log larger than the scan cap is scanned a block of lines at a time and comes back whole, its token hidden', async () => {
  const a = makeA({ posts: 40 });
  const logSize = fs.statSync(path.join(a.root, 'messages.jsonl')).size;
  const b = await backUp(a, { maxText: 4096 });
  assert.ok(logSize > 3 * 4096, 'premise: the log is several blocks long: ' + logSize);
  const { r, seen } = await restoreOnB(b, a);
  assert.ok(r.board && r.board.left === 0, JSON.stringify(r.board));
  assert.equal(seen.posts.filter((t) => t.startsWith('Catalogue note ')).length, 40);
  assert.ok(seen.posts.includes('The proofs go to the printer on Friday.'));
  assert.equal(seen.logHasToken, false);
});

test('control: the same large log in a root not marked for line blocks is skipped as too large to scan', async () => {
  const a = makeA({ posts: 40 });
  const member = backupkeys.newMemberKey(), nk = crypto.randomBytes(32), dev = crypto.generateKeyPairSync('ed25519');
  const root = boardOf(a);
  const work = fs.mkdtempSync(path.join(SANDBOX, 'cw-'));
  fs.writeFileSync(path.join(work, 'a.md'), 'a');
  let keyN = 0;
  const r = await snap.takeSnapshot({ roots: [{ name: 'workers', path: work }, { name: 'board', path: root.path, optional: true, only: root.only }],
    memberPk: member.pk, namingKey: nk, namingKeyId: backupkeys.namingKeyId(nk), deviceKey: dev.privateKey, ctx: { org: 'o', member: 'm', epoch: '1', period: PERIOD, snapshot: SNAP_ID } }, {
    now: () => NOW, maxText: 4096,
    uploadChunks: async (d, batch) => ({ ok: true, keys: new Map(batch.map((x) => [x.name, `o/m/1/${PERIOD}/${String(++keyN).padStart(64, '0')}`])), lockedUntil: new Map(batch.map((x) => [x.name, NOW + 40 * 86400000])), bucket: 'b/' }),
    uploadManifest: async () => ({ ok: true, key: `o/m/1/${PERIOD}/${'f'.repeat(64)}`, lockedUntilMs: NOW + 40 * 86400000 }),
  });
  assert.equal(r.ok, true, r.because);
  const why = Object.fromEntries((r.skippedList || []).map((x) => [x.path, x.why]));
  assert.match(why['board/messages.jsonl'] || '', /too large to scan/, JSON.stringify(r.skippedList));
});

test('a handover\'s restore takes no rooms: a `board` in its pack stays in the restore folder', async () => {
  const a = makeA();
  const b = await backUp(a);
  const plain = { ...restoreworld, finishRestoreWorld: (o) => restoreworld.finishRestoreWorld({ ...o, board: undefined }) };
  const { r, seen } = await restoreOnB(b, a, { restoreworld: plain });
  assert.equal(r.board, undefined);
  assert.equal(seen.room, null);
  assert.ok((r.kept || []).includes('board'), 'the rooms were not shown as kept: ' + JSON.stringify(r.kept));
});

test('a finish that stopped part way carries on when run again, and a Kosmos used before it is still refused', () => {
  const world = fs.mkdtempSync(path.join(SANDBOX, 'w-'));
  const restoreDir = path.join(world, 'restored'), dataDir = path.join(world, 'Kosmos');
  fs.mkdirSync(path.join(restoreDir, 'board', 'chats'), { recursive: true });
  fs.mkdirSync(dataDir);
  fs.writeFileSync(path.join(restoreDir, 'board', 'messages.jsonl'), '{}\n');
  fs.writeFileSync(path.join(restoreDir, 'board', 'chats', 'direct..ann.json'), '{}');
  // The first finish moved messages.jsonl and stopped before chats/.
  fs.writeFileSync(path.join(world, 'restore-board-begun'), '');
  fs.renameSync(path.join(restoreDir, 'board', 'messages.jsonl'), path.join(dataDir, 'messages.jsonl'));
  const again = restoreworld.finishBoard(restoreDir, dataDir, null, () => {}, world);
  assert.deepEqual(again, { restored: 1, left: 0 });
  assert.ok(fs.existsSync(path.join(dataDir, 'chats', 'direct..ann.json')));
  // Without the mark, rooms already there are the person's own: refused, as before.
  const other = fs.mkdtempSync(path.join(SANDBOX, 'w-'));
  fs.mkdirSync(path.join(other, 'restored', 'board'), { recursive: true });
  fs.mkdirSync(path.join(other, 'Kosmos'));
  fs.writeFileSync(path.join(other, 'restored', 'board', 'messages.jsonl'), '{}\n');
  fs.writeFileSync(path.join(other, 'Kosmos', 'Messages.jsonl'), 'mine');   // a different case is the same file on a Mac
  const refused = restoreworld.finishBoard(path.join(other, 'restored'), path.join(other, 'Kosmos'), null, () => {}, other);
  assert.match(refused.because, /already has rooms/);
  assert.equal(fs.existsSync(path.join(other, 'restore-board-begun')), false);
});

test('each room is pointed at its own restored folder, never another room\'s and never back at the old computer', () => {
  const nw = fs.mkdtempSync(path.join(SANDBOX, 'rp-'));
  const projectsDir = path.join(nw, 'projects'), restoreDir = path.join(nw, 'restored');
  for (const d of ['website', 'Projects/site', 'site']) fs.mkdirSync(path.join(projectsDir, ...d.split('/')), { recursive: true });
  fs.mkdirSync(path.join(restoreDir, 'elsewhere', 'far'), { recursive: true });   // there, and still not used (review 3)
  const list = [
    { id: 'a', folder: '/Users/x/Kosmos/Projects/website' },
    { id: 'b', folder: '/Users/x/code/website' },                 // outside the projects folder, not kept: missing
    { id: 'c', folder: '/Users/x/Kosmos/Projects/site' },          // not the nested Projects/site
    { id: 'far', folder: '/Volumes/disk/far' },                    // kept elsewhere: listed for the person, never live
    { id: 'd', folder: '/Users/x/Kosmos/Projects/gone' },          // not in the snapshot: missing
    { id: 'e', folder: '/Users/x/Kosmos/Projects/website' },       // the same folder as a: never handed to two rooms
  ];
  const got = board.repointProjects(JSON.stringify(list), { projectsDir, restoreDir, origin: { projectsDir: '/Users/x/Kosmos/Projects' }, segment: (id) => tick.rootSegment(id) });
  const f = Object.fromEntries(JSON.parse(got.text).map((p) => [p.id, p.folder]));
  assert.equal(f.a, path.join(projectsDir, 'website'));
  assert.equal(f.c, path.join(projectsDir, 'site'));
  for (const id of ['b', 'd', 'e', 'far']) {
    assert.ok(f[id].startsWith(path.join(projectsDir, board.NOT_RESTORED) + path.sep), `${id}: ${f[id]}`);
    assert.equal(fs.existsSync(f[id]), false);
  }
  assert.deepEqual([got.moved, got.missing], [2, 4]);
  // No origin (a backup taken before it was recorded): nothing is guessed from names.
  const blind = board.repointProjects(JSON.stringify(list.slice(0, 1)), { projectsDir, restoreDir, origin: null, segment: (id) => tick.rootSegment(id) });
  assert.ok(JSON.parse(blind.text)[0].folder.includes(board.NOT_RESTORED));
});

test('the rooms are backed up only when asked, and only under words that name them', () => {
  const store = require('./store');
  fs.writeFileSync(path.join(store.ROOT, 'projects.json'), '[]');
  assert.equal(tick.inputsHere().board, null, 'the data export and a handover took rooms');
  assert.equal(tick.inputsHere({ withBoard: true }).board.name, 'board');
  const pb = require('./personalbackup');
  const said = (backsUp) => pb.wordsNameRooms({ orgenroll: { acceptedConsent: () => ({ backsUp }) } });
  assert.equal(said(['your agents\' folders and the files in them', 'your project folders', 'your conversations with your agents that Kosmos can find on this computer']), false,
    'today\'s personal words do not name the rooms, so they must not be sent');
  assert.equal(said(['your rooms, their posts and files, and your direct messages with your agents']), true);
  assert.equal(pb.wordsNameRooms({ orgenroll: { acceptedConsent: () => { throw new Error('x'); } } }), false);
});

test('the wiring: a personal backup takes the rooms only while its words name them, and a company backup never', () => {
  const store = require('./store');
  fs.mkdirSync(require('./create').WORKERS_DIR, { recursive: true });   // rootsFor gives no roots at all without it
  fs.writeFileSync(path.join(store.ROOT, 'projects.json'), '[]');
  const pb = require('./personalbackup');
  const was = pb.wordsNameRooms;
  try {
    pb.wordsNameRooms = () => false;
    assert.equal(tick.rootsForMode(tick.personalMode()).built.roots.some((r) => r.name === 'board'), false);
    pb.wordsNameRooms = () => true;
    assert.equal(tick.rootsForMode(tick.personalMode()).built.roots.some((r) => r.name === 'board'), true);
    assert.equal(tick.rootsForMode(tick.hereMode()).built.roots.some((r) => r.name === 'board'), false, 'a company backup took the rooms');
  } finally { pb.wordsNameRooms = was; }
});

/* A restore folder holding the rooms of a backup, with its origin, for finishBoard. */
function restored({ list = [{ id: 'r1', folder: '/Users/x/Kosmos/Projects/Spring' }], text } = {}) {
  const world = fs.mkdtempSync(path.join(SANDBOX, 'w-'));
  const restoreDir = path.join(world, 'restored'), dataDir = path.join(world, 'Kosmos'), projectsDir = path.join(world, 'projects');
  fs.mkdirSync(path.join(restoreDir, 'board', 'chats'), { recursive: true });
  fs.mkdirSync(dataDir);
  fs.mkdirSync(path.join(projectsDir, 'Spring'), { recursive: true });
  fs.writeFileSync(path.join(restoreDir, 'board', 'projects.json'), text !== undefined ? text : JSON.stringify(list));
  fs.writeFileSync(path.join(restoreDir, 'board', board.ORIGIN), JSON.stringify({ projectsDir: '/Users/x/Kosmos/Projects' }));
  fs.writeFileSync(path.join(restoreDir, 'board', 'messages.jsonl'), '{}\n');
  fs.writeFileSync(path.join(restoreDir, 'board', 'chats', 'direct..ann.json'), '{}');
  return { world, restoreDir, dataDir, projectsDir };
}

test('a finish that stopped before the rooms\' list landed points the rooms home again from the same text', () => {
  const w = restored();
  /* The list cannot be written: the finish stops there. kosmos#9689: the write fails by the store refusing it, not by a
     read-only folder, since Windows ignores a folder's mode bits and the write would land there (nightly windows-rest). */
  const store = require('./store'), save = store.saveFlushed;
  let first, refused = 0;
  store.saveFlushed = (file, ...rest) => { if (path.basename(file) === 'projects.json') { refused++; throw Object.assign(new Error('EACCES: refused'), { code: 'EACCES' }); } return save.call(store, file, ...rest); };
  try { first = restoreworld.finishBoard(w.restoreDir, w.dataDir, w.projectsDir, () => {}, w.world); } finally { store.saveFlushed = save; }
  assert.equal(refused, 1, 'the rooms\' list was never written, so this did not test a failed write');
  assert.match(first.because, /could not be written/);
  assert.equal(fs.existsSync(path.join(w.dataDir, 'messages.jsonl')), false, 'posts moved with no rooms to show them');
  const again = restoreworld.finishBoard(w.restoreDir, w.dataDir, w.projectsDir, () => {}, w.world);
  assert.equal(again.roomsRepointed, 1, JSON.stringify(again));
  assert.equal(JSON.parse(fs.readFileSync(path.join(w.dataDir, 'projects.json'), 'utf8'))[0].folder, path.join(w.projectsDir, 'Spring'));
  assert.ok(fs.existsSync(path.join(w.dataDir, 'messages.jsonl')));
  assert.equal(fs.existsSync(path.join(w.restoreDir, 'board')), false, 'the origin or a file was left in the restore folder');
});

test('a rooms\' list that cannot be read restores no posts either, and says so', () => {
  const w = restored({ text: 'not json' });
  const got = restoreworld.finishBoard(w.restoreDir, w.dataDir, w.projectsDir, () => {}, w.world);
  assert.match(got.because, /list of rooms in this backup could not be read/);
  assert.equal(got.restored, 0);
  assert.deepEqual(fs.readdirSync(w.dataDir), []);
});

test('a planted origin or folder can only point a room inside the new Kosmos', () => {
  const nw = fs.mkdtempSync(path.join(SANDBOX, 'pl-'));
  const projectsDir = path.join(nw, 'projects'), restoreDir = path.join(nw, 'restored');
  fs.mkdirSync(path.join(projectsDir, 'etc'), { recursive: true });
  const list = [{ id: 'x', folder: '/etc' }, { id: 'y', folder: '/Users/someone/.ssh' }, { id: 'z', folder: '../../etc' }];
  const got = board.repointProjects(JSON.stringify(list), { projectsDir, restoreDir, origin: { projectsDir: '/' }, segment: (id) => tick.rootSegment(id) });
  for (const p of JSON.parse(got.text)) {
    const inNew = [projectsDir, restoreDir].some((d) => p.folder.startsWith(d + path.sep));
    assert.ok(inNew, `${p.id} points outside the new Kosmos: ${p.folder}`);
  }
});

test('only the room logs are scanned in line blocks: a large .jsonl a person posted is still skipped', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(SANDBOX, 'lb-')));
  const line = (i) => JSON.stringify({ seq: i, text: 'a post about the spring catalogue and its printing. '.repeat(3) }) + '\n';
  const big = Array.from({ length: 200 }, (_, i) => line(i)).join('');
  fs.writeFileSync(path.join(root, 'messages.jsonl'), big);
  fs.mkdirSync(path.join(root, 'attachments', 'project', 'p', 'a1'), { recursive: true });
  fs.writeFileSync(path.join(root, 'attachments', 'project', 'p', 'a1', 'export.jsonl'), big);
  const work = fs.mkdtempSync(path.join(SANDBOX, 'lw-'));
  fs.writeFileSync(path.join(work, 'a.md'), 'a');
  const member = backupkeys.newMemberKey(), nk = crypto.randomBytes(32), dev = crypto.generateKeyPairSync('ed25519');
  let keyN = 0;
  const r = await snap.takeSnapshot({ roots: [{ name: 'workers', path: work },
    { name: 'board', path: root, optional: true, only: ['attachments/project/p/a1/export.jsonl', 'messages.jsonl'], lineBlocks: [...board.LINE_BLOCKS] }],
  memberPk: member.pk, namingKey: nk, namingKeyId: backupkeys.namingKeyId(nk), deviceKey: dev.privateKey, ctx: { org: 'o', member: 'm', epoch: '1', period: PERIOD, snapshot: SNAP_ID } }, {
    now: () => NOW, maxText: 4096,
    uploadChunks: async (d, batch) => ({ ok: true, keys: new Map(batch.map((x) => [x.name, `o/m/1/${PERIOD}/${String(++keyN).padStart(64, '0')}`])), lockedUntil: new Map(batch.map((x) => [x.name, NOW + 40 * 86400000])), bucket: 'b/' }),
    uploadManifest: async () => ({ ok: true, key: `o/m/1/${PERIOD}/${'f'.repeat(64)}`, lockedUntilMs: NOW + 40 * 86400000 }),
  });
  assert.equal(r.ok, true, r.because);
  const why = Object.fromEntries((r.skippedList || []).map((x) => [x.path, x.why]));
  assert.equal(why['board/messages.jsonl'], undefined, 'the room log was skipped');
  assert.match(why['board/attachments/project/p/a1/export.jsonl'] || '', /too large to scan/);
  assert.equal(r.files, 2);
});

test('a backup with no list of rooms brings back only the direct messages, and says so', () => {
  const w = restored();
  fs.unlinkSync(path.join(w.restoreDir, 'board', 'projects.json'));
  fs.mkdirSync(path.join(w.restoreDir, 'board', 'attachments', 'project', 'p'), { recursive: true });
  fs.writeFileSync(path.join(w.restoreDir, 'board', 'attachments', 'project', 'p', 'a.txt'), 'room file');
  fs.writeFileSync(path.join(w.restoreDir, 'board', 'chats', 'r1.ann.json'), '{}');   // a room's own thread
  const got = restoreworld.finishBoard(w.restoreDir, w.dataDir, w.projectsDir, () => {}, w.world);
  assert.match(got.because || '', /no list of rooms/);
  assert.ok(fs.existsSync(path.join(w.dataDir, 'chats', 'direct..ann.json')), 'the direct messages did not come back');
  for (const rel of ['messages.jsonl', 'chats/r1.ann.json', 'attachments/project/p/a.txt']) {
    assert.equal(fs.existsSync(path.join(w.dataDir, ...rel.split('/'))), false, `${rel} came back with no room to show it in`);
    assert.ok(fs.existsSync(path.join(w.restoreDir, 'board', ...rel.split('/'))), `${rel} should stay, shown as kept`);
  }
  // CONTROL: the same restore with its list brings them all.
  const c = restored();
  restoreworld.finishBoard(c.restoreDir, c.dataDir, c.projectsDir, () => {}, c.world);
  assert.ok(fs.existsSync(path.join(c.dataDir, 'messages.jsonl')));
});

test('a finish that returned leaves no mark: asking again later meets a Kosmos in use and is refused', () => {
  const w = restored();
  fs.writeFileSync(path.join(w.restoreDir, 'board', 'chats', 'direct..bo.json'), '{}');
  const first = restoreworld.finishBoard(w.restoreDir, w.dataDir, w.projectsDir, () => {}, w.world);
  assert.equal(first.because, undefined, JSON.stringify(first));
  assert.equal(fs.existsSync(path.join(w.world, 'restore-board-begun')), false, 'the mark outlived the finish');
  fs.mkdirSync(path.join(w.restoreDir, 'board', 'chats'), { recursive: true });
  fs.writeFileSync(path.join(w.restoreDir, 'board', 'chats', 'direct..cy.json'), '{}');   // a leftover
  const again = restoreworld.finishBoard(w.restoreDir, w.dataDir, w.projectsDir, () => {}, w.world);
  assert.match(again.because || '', /already has rooms/);
  assert.equal(fs.existsSync(path.join(w.dataDir, 'chats', 'direct..cy.json')), false);
});

test('a room log written to during the snapshot comes back as it stood, and one caught mid-line loses only that line', async () => {
  const a = makeA({ posts: 3 });
  const log = path.join(a.root, 'messages.jsonl');
  const stood = fs.readFileSync(log);
  // The board posting as the snapshot reads: the log gains a line the moment it is opened.
  const growing = Object.assign(Object.create(fs), {
    openSync(p, ...rest) { if (String(p) === log || String(p).endsWith('/board/messages.jsonl') || p === fs.realpathSync(log)) fs.appendFileSync(log, '{"late":"a post after the walk"}\n'); return fs.openSync(p, ...rest); },
  });
  const b = await backUp(a, { fsDep: growing });
  const { r } = await restoreOnB(b, a);
  const dataDir = path.join(worlds.envOverridesFor(worlds.baseRoot(process.env), r.world).AGENT_WORKFORCE_DATA, 'Kosmos');
  assert.ok(fs.readFileSync(log).length > stood.length, 'premise: the log grew during the snapshot');
  // The same records as it stood (the planted token is hidden, so the bytes differ there), and not the late one.
  const lines = (buf) => buf.toString('utf8').split('\n');
  const back = fs.readFileSync(path.join(dataDir, 'messages.jsonl'));
  assert.equal(back[back.length - 1], 0x0a, 'the restored log ends part way through a line');
  assert.equal(lines(back).length, lines(stood).length, 'the restored log does not hold the records as they stood');
  assert.ok(!back.includes('a post after the walk'), 'a post written after the walk came back');
  for (const l of lines(back).filter(Boolean)) JSON.parse(l);
  // Mid-line: the board is part way through writing a post when the backup walks.
  const c = makeA({ posts: 3 });
  const whole = fs.readFileSync(path.join(c.root, 'messages.jsonl'));
  fs.appendFileSync(path.join(c.root, 'messages.jsonl'), '{"half":"a post being wr');
  const cb = await backUp(c);
  const { r: cr } = await restoreOnB(cb, c);
  const cData = path.join(worlds.envOverridesFor(worlds.baseRoot(process.env), cr.world).AGENT_WORKFORCE_DATA, 'Kosmos');
  const cBack = fs.readFileSync(path.join(cData, 'messages.jsonl'));
  assert.equal(lines(cBack).length, lines(whole).length, 'a half-written line came back, or a whole one was lost');
  assert.ok(!cBack.includes('a post being wr'));
  for (const l of lines(cBack).filter(Boolean)) JSON.parse(l);
});

test('control: any other board file that grew during the snapshot is still skipped', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(SANDBOX, 'gr-')));
  fs.writeFileSync(path.join(root, 'room-seen.json'), '{"a":1}');
  const work = fs.mkdtempSync(path.join(SANDBOX, 'gw-'));
  fs.writeFileSync(path.join(work, 'a.md'), 'a');
  const growing = Object.assign(Object.create(fs), {
    openSync(p, ...rest) { if (String(p).endsWith('room-seen.json')) fs.writeFileSync(p, '{"a":1,"b":2}'); return fs.openSync(p, ...rest); },
  });
  const member = backupkeys.newMemberKey(), nk = crypto.randomBytes(32), dev = crypto.generateKeyPairSync('ed25519');
  let keyN = 0;
  const r = await snap.takeSnapshot({ roots: [{ name: 'workers', path: work },
    { name: 'board', path: root, optional: true, only: ['room-seen.json'], lineBlocks: [...board.LINE_BLOCKS] }],
  memberPk: member.pk, namingKey: nk, namingKeyId: backupkeys.namingKeyId(nk), deviceKey: dev.privateKey, ctx: { org: 'o', member: 'm', epoch: '1', period: PERIOD, snapshot: SNAP_ID } }, {
    fs: growing, now: () => NOW,
    uploadChunks: async (d, batch) => ({ ok: true, keys: new Map(batch.map((x) => [x.name, `o/m/1/${PERIOD}/${String(++keyN).padStart(64, '0')}`])), lockedUntil: new Map(batch.map((x) => [x.name, NOW + 40 * 86400000])), bucket: 'b/' }),
    uploadManifest: async () => ({ ok: true, key: `o/m/1/${PERIOD}/${'f'.repeat(64)}`, lockedUntilMs: NOW + 40 * 86400000 }),
  });
  assert.equal(r.ok, true, r.because);
  const why = Object.fromEntries((r.skippedList || []).map((x) => [x.path, x.why]));
  assert.match(why['board/room-seen.json'] || '', /grew while the snapshot was taken/);
});

test('a link inside the new Kosmos is never followed: no folder is made outside it, nothing is written there', () => {
  const w = restored();
  fs.mkdirSync(path.join(w.restoreDir, 'board', 'task-chats', 'sub'), { recursive: true });
  fs.writeFileSync(path.join(w.restoreDir, 'board', 'task-chats', 'sub', 'x.jsonl'), '{}\n');
  const outside = fs.mkdtempSync(path.join(SANDBOX, 'out-'));
  fs.symlinkSync(outside, path.join(w.dataDir, 'task-chats'));
  // As a fresh Kosmos it reads as already having rooms and is refused (safe); a finish that crashed part way carries on
  // past that check, so that is where the link is met.
  fs.writeFileSync(path.join(w.world, 'restore-board-begun'), '');
  const got = restoreworld.finishBoard(w.restoreDir, w.dataDir, w.projectsDir, () => {}, w.world);
  assert.ok(got.left >= 1, JSON.stringify(got));
  assert.deepEqual(fs.readdirSync(outside), [], 'a folder or file was made outside the new Kosmos');
  assert.ok(fs.existsSync(path.join(w.dataDir, 'messages.jsonl')), 'CONTROL: the rest still came back');
});

test('a room log with no whole line yet is skipped and says so; a non-log file in a log folder is stored whole', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(SANDBOX, 'nl-')));
  fs.writeFileSync(path.join(root, 'messages.jsonl'), '{"half":"no newline yet');
  fs.mkdirSync(path.join(root, 'task-chats'));
  fs.writeFileSync(path.join(root, 'task-chats', 'notes.txt'), 'a line\nhalf a line');
  const work = fs.mkdtempSync(path.join(SANDBOX, 'nw-'));
  fs.writeFileSync(path.join(work, 'a.md'), 'a');
  const member = backupkeys.newMemberKey(), nk = crypto.randomBytes(32), dev = crypto.generateKeyPairSync('ed25519');
  let keyN = 0;
  const r = await snap.takeSnapshot({ roots: [{ name: 'workers', path: work },
    { name: 'board', path: root, optional: true, only: ['messages.jsonl', 'task-chats/notes.txt'], lineBlocks: [...board.LINE_BLOCKS] }],
  memberPk: member.pk, namingKey: nk, namingKeyId: backupkeys.namingKeyId(nk), deviceKey: dev.privateKey, ctx: { org: 'o', member: 'm', epoch: '1', period: PERIOD, snapshot: SNAP_ID } }, {
    now: () => NOW,
    uploadChunks: async (d, batch) => ({ ok: true, keys: new Map(batch.map((x) => [x.name, `o/m/1/${PERIOD}/${String(++keyN).padStart(64, '0')}`])), lockedUntil: new Map(batch.map((x) => [x.name, NOW + 40 * 86400000])), bucket: 'b/' }),
    uploadManifest: async () => ({ ok: true, key: `o/m/1/${PERIOD}/${'f'.repeat(64)}`, lockedUntilMs: NOW + 40 * 86400000 }),
  });
  assert.equal(r.ok, true, r.because);
  const why = Object.fromEntries((r.skippedList || []).map((x) => [x.path, x.why]));
  assert.match(why['board/messages.jsonl'] || '', /no whole line yet/);
  assert.equal(why['board/task-chats/notes.txt'], undefined, 'a file that is not a log was cut or skipped');
  assert.equal(r.files, 2);
});

/* Slice 2: the person's settings on computer A, beside what must never go. */
function withSettings(a) {
  // this computer's state beside the person's choices: only the choices may come back (review 2).
  fs.writeFileSync(path.join(a.root, 'settings.json'), JSON.stringify({ timezone: 'America/Chicago', textSize: 'large', showDiagnostics: true,
    tasksTabShown: true, tasksTabShownAt: '2026-12-01T00:00:00Z', laterMachineKey: 'x', updatedAt: '2026-12-01T00:00:00Z' }));
  // About you and the language, written by the board's own modules so their shapes are the real ones (review 2).
  a.lang = inBoard(a.roots, `
    const you = require(E + '/you'), pl = require(E + '/personlanguage');
    you.save({ name: 'Ann', does: 'runs a small bookshop', know: 'Closed on Mondays.' });
    const tag = pl.CHOICES.find((c) => c.tag !== 'en').tag;
    if (!pl.setChoice(tag).ok) throw new Error('setChoice');
    return tag;`);
  fs.mkdirSync(path.join(a.root, 'you-avatar'), { recursive: true });
  fs.writeFileSync(path.join(a.root, 'you-avatar', 'picture.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]));
  for (const n of ['agent-permission-settings.json', 'community.json', 'marketplace.json', 'first-run.json', 'instruction-adds.json']) fs.writeFileSync(path.join(a.root, n), '{"on":true}');
  return a;
}

test('slice 2: the person\'s settings and picture come back on a second computer, and nothing on the never list does', async () => {
  const a = withSettings(makeA());
  const b = await backUp(a, { groups: { rooms: true, settings: true } });
  const { r } = await restoreOnB(b, a);
  const dataDir = path.join(worlds.envOverridesFor(worlds.baseRoot(process.env), r.world).AGENT_WORKFORCE_DATA, 'Kosmos');
  const s = JSON.parse(fs.readFileSync(path.join(dataDir, 'settings.json'), 'utf8'));
  assert.deepEqual(s, { timezone: 'America/Chicago', textSize: 'large' }, 'this computer\'s state came back with the choices');
  // Read back on B by the board's own modules.
  const back = inBoard(worlds.envOverridesFor(worlds.baseRoot(process.env), r.world), `
    const you = require(E + '/you'), pl = require(E + '/personlanguage');
    return { you: you.read(), lang: pl.readChoice(), setUp: require(E + '/firstrun').seen() };`);
  assert.equal(back.setUp.done, true, 'kosmos#11281: it opened on the welcome, over everything that came back');
  assert.equal(back.you.state, 'saved', JSON.stringify(back.you));
  assert.equal(back.you.you.does, 'runs a small bookshop');
  assert.equal(back.you.you.know, 'Closed on Mondays.');
  assert.deepEqual([back.lang.ok, back.lang.choice], [true, a.lang], JSON.stringify(back.lang));
  assert.ok(fs.existsSync(path.join(dataDir, 'you-avatar', 'picture.png')));
  for (const n of ['agent-permission-settings.json', 'community.json', 'marketplace.json', 'instruction-adds.json']) {
    assert.equal(fs.existsSync(path.join(dataDir, n)), false, `${n} came back`);
  }
  // kosmos#11281: this one is there, and is the new Kosmos's own, never the old computer's.
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(dataDir, 'first-run.json'), 'utf8'))), ['completedAt']);
  assert.ok(fs.existsSync(path.join(dataDir, 'projects.json')), 'the rooms came back too');
});

test('slice 2: settings.json leaves the computer with the person\'s choices only (review 4)', async () => {
  const a = withSettings(makeA());
  const b = await backUp(a, { groups: { rooms: false, settings: true } });
  const text = b.stored().join('\n');
  assert.ok(text.includes('"timezone"') && text.includes('America/Chicago'), 'premise: the stored settings could be read back');
  for (const k of ['showDiagnostics', 'tasksTabShown', 'laterMachineKey', 'updatedAt']) assert.ok(!text.includes(k), `${k} left the computer`);
});

test('slice 2: a left-out line names only what that backup holds (review 4)', () => {
  const a = withSettings(makeA());
  const said = (groups) => {
    const bo = board.rootFor(a.root, groups);
    const built = tick.rootsFor({ workersDir: a.roots.AGENT_WORKFORCE_WORKERS, projectsDir: a.roots.AGENT_WORKFORCE_PROJECTS, agents: [], projects: [],
      protect: [a.root], board: { ...bo, cut: true } });
    return (built.left.find((x) => /^some of /.test(x.what)) || {}).what;
  };
  assert.equal(said({ rooms: false, settings: true }), 'some of the settings');
  assert.equal(said({ rooms: true, settings: false }), 'some of the rooms and direct messages');
  assert.equal(said({ rooms: true, settings: true }), 'some of the rooms, direct messages and settings');
});

test('slice 2: each line brings only what it names', () => {
  const a = withSettings(makeA());
  const roomsOnly = board.rootFor(a.root, { rooms: true, settings: false }).only;
  assert.ok(roomsOnly.includes('projects.json') && !roomsOnly.some((r) => board.isSettings(r)), JSON.stringify(roomsOnly));
  const settingsOnly = board.rootFor(a.root, { rooms: false, settings: true }).only;
  assert.deepEqual([...settingsOnly].sort(), ['agent-language.json', 'settings.json', 'you-avatar/picture.png', 'you.json']);
  assert.equal(board.rootFor(a.root, { rooms: false, settings: false }), null);
  assert.equal(board.wordsNameSettings(['your Kosmos settings, and what you told Kosmos about yourself']), true);
  assert.equal(board.wordsNameSettings(['your agents\' folders and the files in them', 'your project folders',
    'your conversations with your agents that Kosmos can find on this computer']), false, 'today\'s words name no settings');
});

test('slice 2: settings come back with no list of rooms, and never over a setting the new Kosmos already has', () => {
  const w = restored();
  fs.unlinkSync(path.join(w.restoreDir, 'board', 'projects.json'));
  fs.writeFileSync(path.join(w.restoreDir, 'board', 'settings.json'), '{"textSize":"large"}');
  fs.writeFileSync(path.join(w.restoreDir, 'board', 'you.json'), '{"about":"restored"}');
  fs.writeFileSync(path.join(w.dataDir, 'you.json'), '{"about":"already here"}');
  const got = restoreworld.finishBoard(w.restoreDir, w.dataDir, w.projectsDir, () => {}, w.world);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(w.dataDir, 'settings.json'), 'utf8')), { textSize: 'large' });
  assert.equal(fs.readFileSync(path.join(w.dataDir, 'you.json'), 'utf8'), '{"about":"already here"}', 'a setting was written over');
  assert.equal(fs.existsSync(path.join(w.dataDir, 'messages.jsonl')), false);
  // Restored: the direct message and settings.json. Left: you.json (one already there), messages.jsonl (no list).
  assert.equal(got.restored, 2, JSON.stringify(got));
  assert.equal(got.left, 2, JSON.stringify(got));
  assert.match(got.because || '', /direct messages and settings/);
});

test('slice 2 wiring: the personal backup takes settings only while its words name them', () => {
  const store = require('./store');
  fs.mkdirSync(require('./create').WORKERS_DIR, { recursive: true });
  fs.writeFileSync(path.join(store.ROOT, 'settings.json'), '{}');
  const pb = require('./personalbackup');
  const was = [pb.wordsNameRooms, pb.wordsNameSettings];
  const only = () => (tick.rootsForMode(tick.personalMode()).built.roots.find((r) => r.name === 'board') || { only: [] }).only;
  try {
    pb.wordsNameRooms = () => false;
    pb.wordsNameSettings = () => false;
    assert.equal(only().includes('settings.json'), false);
    pb.wordsNameSettings = () => true;
    assert.equal(only().includes('settings.json'), true);
    assert.equal((tick.rootsForMode(tick.hereMode()).built.roots.find((r) => r.name === 'board')), undefined, 'a company backup took settings');
  } finally { [pb.wordsNameRooms, pb.wordsNameSettings] = was; }
});

test('slice 2: a settings-only backup restores the settings on their own, and no rooms', async () => {
  const a = withSettings(makeA());
  const b = await backUp(a, { groups: { rooms: false, settings: true } });
  assert.equal(b.built.roots.find((x) => x.name === 'board').only.some((rel) => !board.isSettings(rel)), false, 'premise: settings only');
  const r = await pr.restoreFiles({ key: b.row.key }, { ...b.opts, memberName: 'Ann' });
  assert.equal(r.ok, true, JSON.stringify(r));
  const dataDir = path.join(worlds.envOverridesFor(worlds.baseRoot(process.env), r.world).AGENT_WORKFORCE_DATA, 'Kosmos');
  assert.ok(fs.existsSync(path.join(dataDir, 'settings.json')));
  assert.ok(fs.existsSync(path.join(dataDir, 'you.json')));
  assert.equal(fs.existsSync(path.join(dataDir, 'projects.json')), false);
});

test('slice 2: one picture of the person at a time, and a settings.json that is not an object is left', () => {
  const w = restored();
  fs.mkdirSync(path.join(w.restoreDir, 'board', 'you-avatar'), { recursive: true });
  fs.writeFileSync(path.join(w.restoreDir, 'board', 'you-avatar', 'picture.png'), 'old');
  fs.writeFileSync(path.join(w.restoreDir, 'board', 'settings.json'), '[1,2]');
  fs.mkdirSync(path.join(w.dataDir, 'you-avatar'));
  fs.writeFileSync(path.join(w.dataDir, 'you-avatar', 'picture.jpg'), 'new');
  restoreworld.finishBoard(w.restoreDir, w.dataDir, w.projectsDir, () => {}, w.world);
  assert.deepEqual(fs.readdirSync(path.join(w.dataDir, 'you-avatar')), ['picture.jpg'], 'a second picture went beside the one there');
  assert.equal(fs.existsSync(path.join(w.dataDir, 'settings.json')), false, 'a settings.json that is not an object was written');
  // CONTROL: with no picture there, the restored one comes back.
  const c = restored();
  fs.mkdirSync(path.join(c.restoreDir, 'board', 'you-avatar'), { recursive: true });
  fs.writeFileSync(path.join(c.restoreDir, 'board', 'you-avatar', 'picture.png'), 'old');
  restoreworld.finishBoard(c.restoreDir, c.dataDir, c.projectsDir, () => {}, c.world);
  assert.deepEqual(fs.readdirSync(path.join(c.dataDir, 'you-avatar')), ['picture.png']);
});

/* kosmos#11281: whether a finish of these rooms left the new Kosmos set up. */
const FLAG_11281 = 'first-run.json';
const withChoices = (w) => { fs.writeFileSync(path.join(w.restoreDir, 'board', 'settings.json'), '{"timezone":"America/Denver"}'); return w; };
const finish = (w, beat = () => {}) => restoreworld.finishBoard(w.restoreDir, w.dataDir, w.projectsDir, beat, w.world);
const isSetUp = (w) => fs.existsSync(path.join(w.dataDir, FLAG_11281));

test('kosmos#11281: set up only when the finish is over: one that stopped part way is not, and its rerun is', () => {
  const w = withChoices(restored());
  assert.throws(() => finish(w, () => { throw new Error('stopped'); }), /stopped/);
  assert.ok(fs.existsSync(path.join(w.dataDir, 'projects.json')), 'premise: it stopped after the list of rooms landed');
  assert.equal(isSetUp(w), false);
  finish(w);
  assert.ok(Date.parse(JSON.parse(fs.readFileSync(path.join(w.dataDir, FLAG_11281), 'utf8')).completedAt) > 0);
});

test('kosmos#11281: the welcome still shows without rooms, with an empty list of them, or without settings', () => {
  const noList = withChoices(restored());
  fs.rmSync(path.join(noList.restoreDir, 'board', 'projects.json'));
  assert.match(finish(noList).because, /no list of rooms/);
  assert.equal(isSetUp(noList), false);
  const empty = withChoices(restored({ list: [] }));
  assert.equal(finish(empty).roomsRepointed, 0);
  assert.equal(isSetUp(empty), false);
  const noSettings = restored();
  assert.equal(finish(noSettings).roomsRepointed, 1);
  assert.equal(isSetUp(noSettings), false);
});

test('kosmos#11281: a Kosmos that says when its setup finished keeps its own answer', () => {
  const w = withChoices(restored());
  const flag = path.join(w.dataDir, FLAG_11281);
  fs.writeFileSync(flag, '{"completedAt":"2026-01-02T03:04:05.000Z"}');
  assert.equal(finish(w).roomsRepointed, 1);
  assert.equal(JSON.parse(fs.readFileSync(flag, 'utf8')).completedAt, '2026-01-02T03:04:05.000Z');
});
