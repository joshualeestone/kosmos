'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9761: find an existing project folder by the name a person calls it, and say what the folder already is.
   engine/projectfolder.js (detect), engine/projectfind.js (find), GET /api/projects/find, and `kosmos project find` in
   both CLIs. SANDBOX EVERY ROOT BEFORE ANY REQUIRE (HOME included).

     node --test server.project-find-9761.test.js */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-projfind9761-')));
const HOME = path.join(SANDBOX, 'home');
const CODE = path.join(SANDBOX, 'code');          // the walk's only root in the route and CLI tests
const CONFIG = path.join(SANDBOX, 'claude-root'); // Claude's history: <root>/projects/<folder>/<session>.jsonl
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.USERPROFILE = HOME;
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = CONFIG;
process.env.AGENT_WORKFORCE_SCAN_ROOTS = CODE;
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const projectfolder = require('./engine/projectfolder');
const projectfind = require('./engine/projectfind');
const { start, server, boardAuthState } = require('./server');
const projects = require('./engine/projects');
const sendertoken = require('./engine/sendertoken');
const fleet = require('./test-support/fleet');
const cli = require('./tools/windows/kosmos-cli');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');
/* macOS's privacy-prompted places are a Mac rule, built from posix paths ('/Users/x/Documents/'); a Windows path never
   matches them, so these tests say nothing there. Their linux arms are the controls. */
const SKIP_MAC_RULE = require('./test-support/skip-on-win32').skipOnWin32('the macOS privacy rule (#2125) is compared on posix paths, which Windows paths never match');

const write = (f, text = '') => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
/* A git checkout whose origin is `remote`, made by writing the files git itself reads (no git process). */
function gitRepo(dir, remote, more = '') {
  write(path.join(dir, '.git', 'config'), `[core]\n\tbare = false\n${more}[remote "origin"]\n\turl = ${remote}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n`);
  write(path.join(dir, '.git', 'HEAD'), 'ref: refs/heads/main\n');
}
/* Claude's record of having worked in `cwd`. */
function history(cwd) {
  const slot = path.join(CONFIG, 'projects', cwd.replace(/[^A-Za-z0-9]/g, '-'));
  write(path.join(slot, 's1.jsonl'), JSON.stringify({ type: 'user', cwd, message: { content: 'hi' } }) + '\n');
}
const scratch = (name) => fs.mkdtempSync(path.join(SANDBOX, name + '-'));

// ── detect ──────────────────────────────────────────────────────────────────
test('kosmos#9761: detect reads the origin remote (not another remote), the package manager and the agent setup', () => {
  const d = scratch('detect');
  write(path.join(d, '.git', 'config'), '[remote "upstream"]\n\turl = https://github.com/other/fork.git\n[remote "origin"]\n\turl = git@github.com:me/my-app.git\n');
  write(path.join(d, 'pnpm-lock.yaml')); write(path.join(d, 'package.json'), '{}'); write(path.join(d, 'Cargo.toml'));
  write(path.join(d, 'CLAUDE.md'), '# rules'); fs.mkdirSync(path.join(d, '.claude'));
  const r = projectfolder.detect(d);
  assert.deepEqual(r.git, { remote: 'git@github.com:me/my-app.git', repo: 'me/my-app' });
  assert.deepEqual(r.packageManagers, ['pnpm', 'cargo'], 'a package.json beside a pnpm lockfile is pnpm, not npm as well');
  assert.deepEqual(r.agentSetup, ['CLAUDE.md', '.claude folder']);
  const plain = scratch('plain');
  write(path.join(plain, 'package.json'), '{}');
  assert.deepEqual(projectfolder.detect(plain), { git: null, packageManagers: ['npm'], agentSetup: [] }, 'CONTROL: a bare package.json is npm, and nothing else is claimed');
});

test('kosmos#9761: a credential in a remote URL is never shown, and a worktree is followed to its repository', () => {
  const main = scratch('main');
  gitRepo(main, 'https://someone:ghp_SECRETTOKEN@github.com/me/app.git');
  const r = projectfolder.detect(main);
  assert.equal(r.git.remote, 'https://github.com/me/app.git');
  assert.ok(!JSON.stringify(r).includes('SECRET') && !JSON.stringify(r).includes('someone'), 'the credential reached the answer');
  // A worktree: `.git` is a file naming its gitdir, whose `commondir` leads to the repository's config.
  const wtGit = path.join(main, '.git', 'worktrees', 'feature');
  write(path.join(wtGit, 'commondir'), '../..\n');
  const wt = scratch('wt');
  write(path.join(wt, '.git'), `gitdir: ${wtGit}\n`);
  assert.equal(projectfolder.detect(wt).git.repo, 'me/app');
  assert.equal(projectfolder.detect(scratch('nogit')).git, null, 'CONTROL: a folder with no .git is not a checkout');
  // Review 2: git reads userinfo up to the LAST @ before the first /, so a password holding an @ is removed whole.
  const at = scratch('atpw');
  gitRepo(at, 'https://me:p@ss@github.com/me/app.git');
  assert.equal(projectfolder.detect(at).git.remote, 'https://github.com/me/app.git');
  assert.equal(projectfolder.safeRemote('https://github.com/me/a@b.git'), 'https://github.com/me/a@b.git', 'CONTROL: an @ in the path is not userinfo');
});

// ── find ────────────────────────────────────────────────────────────────────
test('kosmos#9761: find matches the folder name, the repository name and partial names, exact first, and stops inside a checkout', async () => {
  const root = scratch('walk');
  gitRepo(path.join(root, 'clients', 'Sunrise-App'), 'https://github.com/me/sunrise-app.git');
  gitRepo(path.join(root, 'clients', 'web2'), 'git@github.com:me/sunrise.git');          // named otherwise; its repository is "sunrise"
  gitRepo(path.join(root, 'old', 'sunrise-backup-2024'), 'https://github.com/me/other.git');
  write(path.join(root, 'clients', 'Sunrise-App', 'vendor', 'sunrise', 'x.txt'));          // inside a checkout: not a project of its own
  const opts = { roots: [{ dir: root, maxDepth: 5 }], platform: 'linux', home: HOME };
  const r = await projectfind.find('sunrise', opts);
  const dirs = r.candidates.map((c) => path.relative(root, c.dir));
  assert.deepEqual(dirs, [path.join('clients', 'web2'), path.join('clients', 'Sunrise-App'), path.join('old', 'sunrise-backup-2024')]);
  assert.deepEqual(r.candidates.map((c) => c.match), [2, 1, 1], 'an exact repository name ranks above a partial folder name');
  const exact = await projectfind.find('Sunrise App', opts);
  assert.equal(path.relative(root, exact.candidates[0].dir), path.join('clients', 'Sunrise-App'), 'case and separators are ignored');
  assert.equal(exact.candidates[0].match, 3);
  assert.deepEqual((await projectfind.find('zebra', opts)).candidates, [], 'CONTROL: a name nothing has finds nothing');
  assert.deepEqual((await projectfind.find('ab', opts)).candidates, [], 'a two-letter name is matched only exactly, never as a part');
});

test('kosmos#9761: a folder Claude has worked in is found outside the walked roots, and ranks above an equal match it did not', async () => {
  const away = scratch('elsewhere');
  const known = path.join(away, 'invoicer');
  write(path.join(known, 'go.mod'));
  history(known);
  const root = scratch('walk2');
  fs.mkdirSync(path.join(root, 'invoicer'));
  const r = await projectfind.find('invoicer', { roots: [{ dir: root, maxDepth: 3 }], configRoots: [CONFIG], platform: 'linux', home: HOME });
  assert.equal(r.candidates.length, 2);
  assert.equal(r.candidates[0].dir, known);
  assert.deepEqual(r.candidates[0].why, ['Claude has worked here']);
  assert.deepEqual(r.candidates[0].detected.packageManagers, ['go']);
  assert.equal(r.candidates[1].dir, path.join(root, 'invoicer'), 'CONTROL: the walked one is still listed');
});

test('kosmos#9761 (#2125): on a Mac nothing inside Desktop, Documents or Downloads is opened, even when Claude has worked there', { skip: SKIP_MAC_RULE }, async () => {
  const home = scratch('machome');
  const inDocs = path.join(home, 'Documents', 'ledger');
  gitRepo(inDocs, 'https://github.com/me/ledger.git');
  gitRepo(path.join(home, 'downloads', 'ledger-copy'), 'https://github.com/me/ledger.git');   // the volume is case-insensitive
  history(inDocs);
  /* The walk's own skip list also names Downloads and Documents; it is turned off in both arms, so the only difference
     between them is the Mac rule this test is about. */
  const opts = (platform) => ({ roots: [{ dir: home, maxDepth: 4 }], configRoots: [CONFIG], platform, home, isScanSkip: () => false });
  const mac = await projectfind.find('ledger', opts('darwin'));
  assert.equal(mac.candidates.length, 1, 'the walk went into a protected folder: ' + mac.candidates.map((c) => c.dir).join(', '));
  assert.equal(mac.candidates[0].dir, inDocs);
  assert.equal(mac.candidates[0].notOpened, true);
  assert.equal(mac.candidates[0].detected, null, 'a protected folder was read for its detection');
  assert.match(projectfind.textOf('ledger', mac), /not looked inside: macOS asks the person/);
  assert.match(projectfind.textOf('ledger', mac), /Not looked in: .*Documents/);
  // CONTROL: the same tree off a Mac is walked and read, so the arm above can fail.
  const linux = await projectfind.find('ledger', opts('linux'));
  assert.equal(linux.candidates.length, 2);
  assert.ok(linux.candidates.every((c) => c.detected && c.detected.git), 'off a Mac the folders are read');
});

test('kosmos#9761 review 1: a worktree whose repository is in Documents, a link into Documents, and iCloud Drive are not opened on a Mac', { skip: SKIP_MAC_RULE }, async () => {
  const home = scratch('machome2');
  const mainRepo = path.join(home, 'Documents', 'atlas');
  gitRepo(mainRepo, 'https://github.com/me/atlas.git');
  const wtGit = path.join(mainRepo, '.git', 'worktrees', 'feature');
  write(path.join(wtGit, 'commondir'), '../..\n');
  const work = path.join(home, 'work');
  write(path.join(work, 'atlas-feature', '.git'), `gitdir: ${wtGit}\n`);       // the worktree: outside, its repository inside
  fs.mkdirSync(path.join(home, 'Library', 'Mobile Documents', 'atlas-icloud'), { recursive: true });
  history(path.join(home, 'Library', 'Mobile Documents', 'atlas-icloud'));
  const link = path.join(scratch('links'), 'atlas-link');
  fs.symlinkSync(mainRepo, link);
  history(link);
  const opts = (platform) => ({ roots: [{ dir: work, maxDepth: 2 }], configRoots: [CONFIG], platform, home, isScanSkip: () => false });
  const mac = await projectfind.find('atlas', opts('darwin'));
  const at = (r, d) => r.candidates.find((c) => c.dir === d);
  assert.deepEqual(at(mac, path.join(work, 'atlas-feature')).detected.git, { remote: null, repo: null, notRead: true }, 'the worktree was followed into Documents');
  assert.match(projectfind.textOf('atlas', mac), /its git repository is in a folder macOS asks about/);
  assert.equal(at(mac, link).notOpened, true, 'a link into Documents was opened');
  assert.equal(at(mac, path.join(home, 'Library', 'Mobile Documents', 'atlas-icloud')).notOpened, true, 'iCloud Drive was opened');
  assert.equal(projectfolder.detect(path.join(work, 'atlas-feature'), { refuse: () => false }).git.repo, 'me/atlas', 'CONTROL: unrefused, the worktree is read');
  const linux = await projectfind.find('atlas', opts('linux'));
  assert.equal(at(linux, link).notOpened, false, 'CONTROL: off a Mac the link is opened');
  assert.equal(at(linux, path.join(work, 'atlas-feature')).detected.git.repo, 'me/atlas');
});

test('kosmos#9761 review 1: a folder inside a hidden project is left out from every source, and Windows paths are quoted as they are', async () => {
  const root = scratch('hide');
  const proj = path.join(root, 'Team Rocket');
  fs.mkdirSync(path.join(proj, 'rocket-sub'), { recursive: true });
  fs.mkdirSync(path.join(root, 'rocket-mine'));
  history(path.join(proj, 'rocket-sub'));
  const base = { roots: [{ dir: root, maxDepth: 3 }], configRoots: [CONFIG], platform: 'linux', home: HOME, projects: [{ id: 'p1', name: 'Team Rocket', folder: proj }] };
  const all = await projectfind.find('rocket', base);
  assert.equal(all.candidates.length, 3, 'CONTROL: unhidden, all three are found: ' + all.candidates.map((c) => c.dir));
  const hid = await projectfind.find('rocket', { ...base, projects: [], hide: [proj] });
  assert.deepEqual(hid.candidates.map((c) => c.dir), [path.join(root, 'rocket-mine')]);
  const text = projectfind.textOf('x', { candidates: [{ dir: 'C:\\Users\\me\\source\\repos\\x', why: ['found on this computer'], match: 3, detected: projectfolder.detect(''), notOpened: false, kosmosProject: null }], lookedIn: [], notLookedIn: [], bounded: {} }, { platform: 'win32' });
  assert.ok(text.includes('kosmos project create "x" "C:\\Users\\me\\source\\repos\\x"'), text);
});

test('kosmos#9761 review 2: a link anywhere in the path into Documents is not followed, as a root or as a folder Claude worked in', { skip: SKIP_MAC_RULE }, async () => {
  const home = scratch('machome3');
  gitRepo(path.join(home, 'Documents', 'work', 'orbit'), 'https://github.com/me/orbit.git');
  fs.symlinkSync(path.join(home, 'Documents', 'work'), path.join(home, 'work'));   // ~/work -> ~/Documents/work
  history(path.join(home, 'work', 'orbit'));                                         // the link is a PARENT component
  const opts = (platform) => ({ roots: [{ dir: path.join(home, 'work'), maxDepth: 3 }], configRoots: [CONFIG], platform, home, isScanSkip: () => false });
  const mac = await projectfind.find('orbit', opts('darwin'));
  assert.equal(mac.candidates.length, 1, 'the linked root was walked: ' + mac.candidates.map((c) => c.why));
  assert.deepEqual([mac.candidates[0].notOpened, mac.candidates[0].detected], [true, null], 'a folder behind a parent link into Documents was read');
  assert.ok(!mac.lookedIn.some((l) => l.includes(path.join(home, 'work'))), 'a root that leads into Documents was listed as looked in');
  const linux = await projectfind.find('orbit', opts('linux'));
  assert.equal(linux.candidates[0].detected.git.repo, 'me/orbit', 'CONTROL: off a Mac the same link is followed and read');
  assert.deepEqual(linux.candidates[0].why.sort(), ['Claude has worked here', 'found on this computer'], 'CONTROL: and the root is walked');
});

test('kosmos#9761 review 2: a hidden project is hidden when reached through a link, and a missing project folder is said', async () => {
  const root = scratch('hide2');
  const real = path.join(scratch('realplace'), 'comet');
  gitRepo(real, 'https://github.com/team/comet.git');
  fs.symlinkSync(real, path.join(root, 'comet'));      // the walk can reach it as root/comet; the project stores the real path
  const roots = [{ dir: root, maxDepth: 2 }];
  // The walk does not descend into a link, so a link as a ROOT is what reaches it; and Claude's records can name it too.
  history(path.join(root, 'comet'));
  const base = { roots, configRoots: [CONFIG], platform: 'linux', home: HOME };
  assert.equal((await projectfind.find('comet', base)).candidates.length, 1, 'CONTROL: unhidden, it is found');
  assert.deepEqual((await projectfind.find('comet', { ...base, hide: [real] })).candidates, [], 'a hidden project was told through a link');
  const gone = await projectfind.find('Vanished Thing', { ...base, projects: [{ id: 'p9', name: 'Vanished Thing', folder: path.join(root, 'no-such') }] });
  assert.equal(gone.candidates.length, 1);
  assert.match(projectfind.textOf('Vanished Thing', gone), /its folder is not on this computer any more/);
});

test('kosmos#9761 review 2: a name in another script is matched, and is not refused as no name', async () => {
  const root = scratch('intl');
  fs.mkdirSync(path.join(root, 'Проект-Луна'));
  const r = await projectfind.find('проект луна', { roots: [{ dir: root, maxDepth: 2 }], platform: 'linux', home: HOME });
  assert.equal(r.candidates.length, 1);
  assert.equal(r.candidates[0].match, 3);
  assert.equal((await projectfind.find('луна', { roots: [{ dir: root, maxDepth: 2 }], platform: 'linux', home: HOME })).candidates.length, 1, 'a part of it');
});

test('kosmos#9761 review 3: a .git or CLAUDE.md inside the folder that is a link into Documents or iCloud Drive is not followed', { skip: SKIP_MAC_RULE }, async () => {
  const home = scratch('machome4');
  const stash = path.join(home, 'Documents', 'repos', 'nova.git');
  write(path.join(stash, 'config'), '[remote "origin"]\n\turl = https://github.com/me/nova.git\n');
  write(path.join(home, 'Library', 'Mobile Documents', 'rules.md'), '# rules');
  const dir = path.join(home, 'work', 'nova');
  fs.mkdirSync(dir, { recursive: true });
  fs.symlinkSync(stash, path.join(dir, '.git'));
  fs.symlinkSync(path.join(home, 'Library', 'Mobile Documents', 'rules.md'), path.join(dir, 'CLAUDE.md'));
  const opts = (platform) => ({ roots: [{ dir: path.join(home, 'work'), maxDepth: 2 }], platform, home, isScanSkip: () => false });
  const mac = (await projectfind.find('nova', opts('darwin'))).candidates[0];
  assert.deepEqual(mac.detected.git, { remote: null, repo: null, notRead: true }, 'a linked .git was read inside Documents');
  assert.deepEqual(mac.detected.agentSetup, [], 'a CLAUDE.md linked into iCloud Drive was opened');
  const linux = (await projectfind.find('nova', opts('linux'))).candidates[0];
  assert.equal(linux.detected.git.repo, 'me/nova', 'CONTROL: off a Mac the link is followed');
  assert.deepEqual(linux.detected.agentSetup, ['CLAUDE.md']);
  // A worktree whose main repository is outside, but whose config is a link into Documents (kosmos#9761 review 4).
  const mainGit = path.join(home, 'work', 'quasar-main', '.git');
  fs.mkdirSync(path.join(mainGit, 'worktrees', 'f'), { recursive: true });
  write(path.join(home, 'Documents', 'quasar.config'), '[remote "origin"]\n\turl = https://github.com/me/quasar.git\n');
  fs.symlinkSync(path.join(home, 'Documents', 'quasar.config'), path.join(mainGit, 'config'));
  write(path.join(mainGit, 'worktrees', 'f', 'commondir'), '../..\n');
  write(path.join(home, 'work', 'quasar-f', '.git'), `gitdir: ${path.join(mainGit, 'worktrees', 'f')}\n`);
  const at = async (pf) => (await projectfind.find('quasar-f', opts(pf))).candidates.find((c) => c.dir === path.join(home, 'work', 'quasar-f'));
  assert.deepEqual((await at('darwin')).detected.git, { remote: null, repo: null, notRead: true }, 'a linked config behind commondir was read');
  assert.equal((await at('linux')).detected.git.repo, 'me/quasar', 'CONTROL: off a Mac it is read');
});

test('kosmos#9761 review 3: one folder reached under two spellings is one candidate, and keeps its Kosmos project', async () => {
  const realRoot = scratch('realcode');
  fs.mkdirSync(path.join(realRoot, 'pulsar'));
  const linkRoot = path.join(scratch('linkhome'), 'work');
  fs.symlinkSync(realRoot, linkRoot);                       // ~/work -> ~/code, walked by the trusted name
  const r = await projectfind.find('pulsar', { roots: [{ dir: linkRoot, maxDepth: 2 }], platform: 'linux', home: HOME,
    projects: [{ id: 'p7', name: 'Pulsar', folder: path.join(realRoot, 'pulsar') }] });
  assert.equal(r.candidates.length, 1, 'listed twice: ' + r.candidates.map((c) => c.dir).join(', '));
  assert.equal(r.candidates[0].kosmosProject.id, 'p7');
  assert.deepEqual(r.candidates[0].why, ['a Kosmos project', 'found on this computer']);
});

test('kosmos#9761: the walk is bounded and says so', async () => {
  const root = scratch('wide');
  for (let i = 0; i < 30; i += 1) fs.mkdirSync(path.join(root, 'proj' + i));
  const r = await projectfind.find('proj', { roots: [{ dir: root, maxDepth: 2 }], platform: 'linux', home: HOME, maxDirs: 10, maxCandidates: 5 });
  assert.equal(r.bounded.dirs, true);
  assert.equal(r.candidates.length, 5);
  assert.match(projectfind.textOf('proj', r), /stopped early/);
});

// ── GET /api/projects/find, and both CLIs ──────────────────────────────────
const BOARD = 'BOARDTOKEN_test_9761_projfind_0123456789abcdef';
let base;
let made = null;
test.before(async () => { await start(0); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => { try { server.close(); } catch { /* already down */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

function setUp(t, enforce = true) {
  const board = fleet.install([fleet.agent('mara', { state: 'idle' }), fleet.agent('otto', { state: 'idle' })]);
  const was = { on: boardAuthState.on, token: boardAuthState.token };
  boardAuthState.on = enforce; boardAuthState.token = BOARD;
  t.after(() => { boardAuthState.on = was.on; boardAuthState.token = was.token; board.restore(); });
  if (!made) {
    gitRepo(path.join(CODE, 'apps', 'moonbeam'), 'https://github.com/me/moonbeam.git');
    write(path.join(CODE, 'apps', 'moonbeam', 'CLAUDE.md'), '# its own rules');
    write(path.join(CODE, 'apps', 'moonbeam', 'yarn.lock'));
    /* otto's project, where Kosmos puts projects: inside a walked root, and in Claude's history too (review 1), so a
       caller not on it would be told of it by any of the three sources if the narrowing failed. */
    const secret = path.join(CODE, 'Kosmos', 'Projects', 'Moonbeam Ops');
    gitRepo(secret, 'https://github.com/team/moonbeam-ops.git');
    history(secret);
    history(path.join(CODE, 'Kosmos', 'Projects', 'Moonbeam Ops', 'sub'));
    const r = projects.create({ name: 'Moonbeam Ops', folder: secret, agents: ['otto'] });
    assert.ok(r && (r.ok !== false), JSON.stringify(r));
    made = { secret };
  }
  return { mara: sendertoken.mint('mara').token, otto: sendertoken.mint('otto').token };
}
const ask = async (name, headers = {}, extra = '&as=text') => {
  const r = await fetch(base + '/api/projects/find?name=' + encodeURIComponent(name) + extra, { headers });
  return { status: r.status, text: await r.text() };
};

test('kosmos#9761: the route answers with each folder, what it already is, and the line that makes it a project', async (t) => {
  setUp(t);
  const r = await ask('moonbeam', { 'x-kosmos-board-token': BOARD });
  assert.equal(r.status, 200, r.text);
  assert.ok(r.text.includes(path.join(CODE, 'apps', 'moonbeam')), r.text);
  assert.match(r.text, /git, remote https:\/\/github\.com\/me\/moonbeam\.git; yarn; its own agent setup \(CLAUDE\.md\)/);
  assert.match(r.text, /it has its own agent setup: work with it, do not replace it\./);
  assert.match(r.text, /to make it a project: kosmos project create "moonbeam" "/);
  assert.match(r.text, /already a Kosmos project: kosmos project show /, 'the board token sees every Kosmos project');
  assert.equal((await ask('  ', { 'x-kosmos-board-token': BOARD })).status, 400);
  assert.equal((await ask('луна', { 'x-kosmos-board-token': BOARD })).status, 200, 'a name in another script was refused as no name');
});

test('kosmos#9761: an agent held to its own token is told only the Kosmos projects it is on', async (t) => {
  const tok = setUp(t);
  const mara = await ask('moonbeam', { 'x-kosmos-agent-token': tok.mara });
  assert.equal(mara.status, 200, mara.text);
  assert.ok(mara.text.includes(path.join(CODE, 'apps', 'moonbeam')), 'the folder on disk was not found');
  assert.ok(!/Moonbeam Ops|moonbeam-ops/.test(mara.text), 'a project it is not on (or a folder inside it) was named: ' + mara.text);
  assert.doesNotMatch(mara.text, /Claude has worked here|folders Claude has worked in/, 'a token-only caller was given Claude\'s records');
  const otto = await ask('moonbeam', { 'x-kosmos-agent-token': tok.otto });
  assert.ok(otto.text.includes(made.secret), 'CONTROL: the member is told its project');
  assert.match(otto.text, /already a Kosmos project: kosmos project show /);
  const board = await ask('moonbeam ops', { 'x-kosmos-board-token': BOARD });
  assert.match(board.text, /Claude has worked here/, 'CONTROL: with the board token Claude\'s records are read, so the arm above can fail');
  // Review 3: another agent's folder (its Files and Inbox) under the workers root is not told to a token-only caller.
  const workers = process.env.AGENT_WORKFORCE_WORKERS;
  fs.mkdirSync(path.join(workers, 'otto', 'Files', 'moonbeam-invoices'), { recursive: true });
  const was = process.env.AGENT_WORKFORCE_SCAN_ROOTS;
  process.env.AGENT_WORKFORCE_SCAN_ROOTS = [CODE, workers].join(path.delimiter);
  t.after(() => { process.env.AGENT_WORKFORCE_SCAN_ROOTS = was; });
  assert.doesNotMatch((await ask('moonbeam', { 'x-kosmos-agent-token': tok.mara })).text, /moonbeam-invoices/, 'another agent\'s Files folder was told');
  assert.match((await ask('moonbeam', { 'x-kosmos-board-token': BOARD })).text, /moonbeam-invoices/, 'CONTROL: the board token is told it');
});

test('kosmos#9761: nobody, another site and a remote session are refused and told nothing', async (t) => {
  const tok = setUp(t);
  const both = { 'x-kosmos-agent-token': tok.mara, 'x-kosmos-board-token': BOARD };
  assert.equal((await ask('moonbeam', both)).status, 200, 'CONTROL');
  for (const [why, headers] of [['no token', {}], ['a token of nobody', { 'x-kosmos-agent-token': 'f'.repeat(64) }],
    ['another site', { ...both, origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }],
    ['a remote session', { ...both, 'x-forwarded-for': '203.0.113.9', 'x-forwarded-host': 'abc.kosmosplus.com', 'x-forwarded-proto': 'https' }]]) {
    const r = await ask('moonbeam', headers);
    assert.ok(r.status >= 400, why + ' got ' + r.status);
    assert.ok(!r.text.includes('moonbeam.git'), why + ' was told a folder');
  }
});

async function win(argv, tok) {
  const out = []; const err = [];
  const code = await cli.main(argv, {
    env: {}, url: base,
    hook: { resolveUrl: () => base, readBoardToken: () => null, agentToken: () => tok },
    out: (s) => out.push(s), err: (s) => err.push(s),
  });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

test('kosmos#9761, Windows: kosmos project find prints the folders, and no name is a usage answer', async (t) => {
  const tok = setUp(t, false);
  const r = await win(['project', 'find', 'moon', 'beam'], tok.mara);
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.includes(path.join(CODE, 'apps', 'moonbeam')), r.out);
  const none = await win(['project', 'find'], tok.mara);
  assert.equal(none.code, 2);
  assert.match(none.err, /Usage: kosmos project find "<name>"/);
});

const MAC_HOME = path.join(SANDBOX, 'kosmos-home');
function mac(args, tok) {
  fs.mkdirSync(path.join(MAC_HOME, 'runtime', 'bin'), { recursive: true });
  try { fs.symlinkSync(process.execPath, path.join(MAC_HOME, 'runtime', 'bin', 'node')); } catch { /* made already */ }
  const env = { ...process.env, KOSMOS_HOME: MAC_HOME, KOSMOS_PORT: String(server.address().port), TMUX_PANE: '', KOSMOS_NO_LEGACY_MIGRATION: '1', KOSMOS_AGENT_TOKEN: tok };
  return new Promise((resolve, reject) => {
    execFile(path.join(__dirname, 'install', 'kosmos'), args, { env, timeout: 30000 }, (e, stdout, stderr) => {
      if (e && typeof e.code !== 'number') { reject(new Error('the CLI gave no exit code: ' + (stderr || e.signal))); return; }
      resolve({ code: e ? e.code : 0, out: (stdout || '') + (stderr || '') });
    });
  });
}

test('kosmos#9761, Mac: kosmos project find prints the folders, and no name is a usage answer', { skip: SKIP_POSIX_SHELL }, async (t) => {
  const tok = setUp(t, false);
  const r = await mac(['project', 'find', 'moonbeam'], tok.mara);
  assert.equal(r.code, 0, r.out);
  assert.ok(r.out.includes(path.join(CODE, 'apps', 'moonbeam')), r.out);
  assert.match(r.out, /to make it a project: kosmos project create "moonbeam"/);
  const none = await mac(['project', 'find'], tok.mara);
  assert.equal(none.code, 2, none.out);
  assert.match(none.out, /Usage: kosmos project find "<name>"/);
});
