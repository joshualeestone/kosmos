#!/usr/bin/env node
'use strict';

/* kosmos#10779: know within the hour when a new Claude Code draws a screen Kosmos no longer reads.
 *
 * On 2026-12-07 Claude Code redrew its question menu and permission prompt; most people had it two days later and we
 * found it on 12-11 by luck (#10763). npm gets a version 1 to 3.5 hours before Claude Code's own installer serves it
 * (12 of 12 releases measured on the card), so this looks every 15 minutes and runs only for a version it has not seen.
 *
 * A run downloads that build into a throwaway folder and checks its published checksum, starts it on a private tmux
 * server with its own settings folder, and points it at a stand-in for the model (tools/lib/claude-redraw-standin.js),
 * so no account and no tokens are used. It brings up our screens at 80 and at 44 columns, runs the real readers
 * (engine/status.js, engine/chat.js) on what is drawn, and presses the key a button would send.
 *
 *   node tools/claude-redraw.js              look; run for a new version; say what must be said (the job runs this)
 *   node tools/claude-redraw.js --run <v>    run one version now with THIS checkout's readers and print the result; sends
 *                                               nothing and remembers nothing, so an unmerged fix never counts as a pass
 *   node tools/claude-redraw.js --check-alive   for another job: says so when no turn has ended for over 3 hours, none could look for over
 *                                               a day, or a message has waited over 3 hours. gap-alarm.js calls it every hour
 *   node tools/claude-redraw.js --seen <id>     "I have read it": ends the message of that id, which says its own command;
 *                                               one without an answer for an hour goes to the second reader
 *   node tools/claude-redraw.js --plist      print the LaunchAgent plist (every 15 minutes) for this checkout
 *   node tools/claude-redraw.js --install    write and load it; from the main checkout only
 *
 * SILENCE IS NOT A PASS. Four results, each with its own words: every screen reads; a screen no longer reads; a screen
 * never came; could not run. A version is marked passed only after a full run in which every screen came and read, and in
 * which the controls below held. Exit: 0 all read or nothing new, 1 a screen no longer reads, 2 anything else
 * (an unwritable claude-passed.json included).
 *
 * It is for a Mac: elsewhere the signature is not checked, and no job is installed.
 *
 * WHAT IT CANNOT SEE: a screen Claude Code's server switches on for an account with no new version.
 *
 * The job judges with the readers of today's main (mainReaders), a run by hand with its own checkout's. SEAMS (tests): CLAUDE_REDRAW_STATE, CLAUDE_REDRAW_MSG_CMD,
 * CLAUDE_REDRAW_TO and CLAUDE_REDRAW_BACKUP (the two readers; an empty backup is none), and the arguments of the functions
 * exported below. Under the test runner nothing is sent. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const standin = require('./lib/claude-redraw-standin');
const { screens, TRUST, wordsUp } = require('./lib/claude-redraw-screens');
const { killServerAt } = require('../test-support/tmux-kill');

const LABEL = 'com.kosmos.claude-redraw';
const BASE = 'https://downloads.claude.ai/claude-code-releases';
const TAGS = 'https://registry.npmjs.org/-/package/@anthropic-ai/claude-code/dist-tags';
const WIDTHS = [80, 44];
const ROWS = 50;
const HOUR = 3600 * 1000;
const TRIES = 3;                  // a run that could not finish is tried this often before it is said
const AGAIN = 6 * HOUR;           // and then said again this often while it lasts
const UNSERVED = 6 * HOUR;        // announced and not there to download is normal this long (npm led the installer by 1 to 3.5 hours)
const MANY = 8;                   // after this many tries it is a version that does not work, not a moment: 12 hours apart, said daily
const BLIND = 24 * HOUR;          // "could not look" is an alarm of its own after this long
const STALE = 3 * HOUR;           // --check-alive; also longer than any run, so an older folder or lock is a dead one's
const ANSWER = 55 * 60000;        // an hour, less the minutes the job that asks may come early
const PENDING = 72 * HOUR;        // a version nobody could judge is tried this long, also once a newer one is out
const SIGNER = 'Q6L2SF6YDW';      // Anthropic's signing team, read from the installed 2.1.345
const TMP = '/private/tmp';       // short, and no user name in a capture
const TMUX = fs.existsSync('/opt/homebrew/bin/tmux') ? '/opt/homebrew/bin/tmux' : 'tmux';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isVersion = (v) => /^\d{1,4}\.\d{1,4}\.\d{1,5}$/.test(String(v));
const cmp = (a, b) => { const [x, y] = [a, b].map((v) => v.split('.').map(Number)); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; };

/* ---------- what is out ---------- */
async function look(get = fetch) {
  const read = async (url) => {
    const r = await get(url, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`);
    return r.text();
  };
  const tags = JSON.parse(await read(TAGS));
  const served = (await read(`${BASE}/latest`)).trim();
  const out = { next: tags.next, latest: tags.latest, installer: served };
  const shown = (k) => `${k} is ${JSON.stringify(String(out[k])).slice(0, 60)}`;
  if (!isVersion(served)) throw new Error('not a version: ' + shown('installer'));
  // A tag of another form (a prerelease) must not hide the others: they are run, and it is said.
  out.odd = ['next', 'latest'].filter((k) => !isVersion(out[k])).map(shown).join('; ');
  return out;
}

/** The versions still to run, oldest first: every one out now, or seen lately, that has no result of its own. A newer
 *  version that reads says nothing about an older one people still get. */
function toRun(out, state, now = Date.now()) {
  const seen = state.versions || {};
  const pending = Object.keys(seen).filter((v) => isVersion(v) && now - (seen[v].seen || 0) < PENDING);
  return [...new Set([...Object.values(out).filter(isVersion), ...pending])].filter((v) => !(seen[v] && seen[v].result)).sort(cmp);
}

/* ---------- one version ---------- */
async function download(version, dir, get = fetch) {
  const plat = `${process.platform}-${process.arch}`;
  const m = await get(`${BASE}/${version}/manifest.json`, { signal: AbortSignal.timeout(20000) });
  if (!m.ok) throw Object.assign(new Error(`no build list for ${version} (${m.status})`), { unserved: m.status === 404 });
  const want = ((await m.json()).platforms || {})[plat];
  if (!want || !/^[0-9a-f]{64}$/.test(want.checksum || '')) throw new Error(`${version} has no build with a checksum for ${plat}`);
  const r = await get(`${BASE}/${version}/${plat}/claude`, { signal: AbortSignal.timeout(10 * 60000) });
  if (!r.ok) throw new Error(`could not download ${version} (${r.status})`);
  const file = path.join(dir, 'claude');
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'wx', 0o700);
  try { for await (const c of r.body) { hash.update(c); fs.writeSync(fd, c); } } finally { fs.closeSync(fd); }
  if (hash.digest('hex') !== want.checksum) throw new Error(`the download of ${version} does not match its checksum`);
  return file;
}

// The dot beside a running tool blinks (measured on 2.1.345), so two looks are compared without it.
const still = (t) => t.replace(/⏺/g, ' ').replace(/[ \t]+$/gm, '');
// The empty input line: nothing is being asked.
const atRest = (t) => /^\s*❯\s*$/m.test(t);
/** The checksum comes from the same place as the program, so it only catches a damaged download. Before anything is run,
 *  the signature says whose program it is. */
function signed(file) {
  if (process.platform !== 'darwin') return;
  try {
    execFileSync('/usr/bin/codesign', ['--verify', '--strict', `-R=anchor apple generic and certificate leaf[subject.OU] = "${SIGNER}"`, file], { timeout: 120000, stdio: ['ignore', 'ignore', 'pipe'] });
  } catch (e) { throw new Error('the program is not signed by Anthropic, so it was not run: ' + String(e.stderr || e.message).trim().split('\n')[0].replace(file, 'it')); }
}

/* ---------- what a run leaves ---------- */
let live = null;                  // the folder of the run going on in this process
/** End a run's tmux servers, and with them its Claude Code and all it started, then remove its folder. */
function clear(dir) {
  for (const w of WIDTHS) { try { killServerAt(TMUX, path.join(dir, `t${w}`), { env: plainEnv(), timeout: 15000, stdio: 'ignore' }); } catch { /* none there */ } }
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });   // a Claude Code just ended may still be writing
}
const plainEnv = () => { const e = { ...process.env, LANG: 'en_US.UTF-8' }; delete e.TMUX; return e; };   // a set TMUX outranks everything but -S
const gone = (pid) => { try { process.kill(pid, 0); return false; } catch (e) { return e.code === 'ESRCH'; } };
/** Folders of runs that were cut off (a logout, a kill): nothing else ever removes them. */
function sweep(now = Date.now(), root = TMP) {
  let names = [];
  try { names = fs.readdirSync(root).filter((n) => /^claude-redraw-\w{6}$/.test(n)); } catch { return []; }
  return names.filter((n) => {
    const dir = path.join(root, n);
    try {
      if (dir === live || fs.lstatSync(dir).uid !== process.getuid()) return false;
      let pid = 0;
      try { pid = Number(fs.readFileSync(path.join(dir, 'pid'), 'utf8')); } catch { /* cut off before it was written, or just made */ }
      const age = now - fs.lstatSync(dir).mtimeMs;
      if (pid > 0 ? !gone(pid) && age < STALE : age < 60000) return false;
      if (pid > 0) clear(dir); else fs.rmdirSync(dir);   // without our pid file it is somebody's unless it is empty
      return true;
    } catch { return false; }
  });
}

const sh = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

// The newest screen alone, without what earlier ones left above it.
const only = (t) => { const at = t.lastIndexOf('❯ SCREEN '); return at < 0 ? t : t.slice(at); };

/** Bring every screen up at one width. Returns [{ id, width, text, came, pressed }]; `pressed` is null when no key was due. */
async function drive({ binary, dir, width, readers }) {
  const work = path.join(dir, String(width), 'bakery-files');
  const cfg = path.join(dir, String(width), 'settings');
  fs.mkdirSync(work, { recursive: true });
  fs.mkdirSync(cfg, { recursive: true });
  fs.writeFileSync(path.join(cfg, '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true, theme: 'dark' }));
  const all = screens(work);
  const start = path.join(dir, String(width), 'start.sh');
  // It starts from an empty environment, so no account, setting or session of the caller reaches it. HOME stays the real
  // one, because macOS looks for a keychain there and asks the person when it finds none; its own files go to cfg.
  const writeStart = () => fs.writeFileSync(start, ['#!/bin/bash',
    ['exec /usr/bin/env -i PATH=/usr/bin:/bin:/usr/sbin:/sbin HOME="$HOME" USER="$USER" TERM="$TERM" TMUX="$TMUX" TMUX_PANE="$TMUX_PANE" LANG=en_US.UTF-8',
      `CLAUDE_CONFIG_DIR=${sh(cfg)} ANTHROPIC_BASE_URL=http://127.0.0.1:${model.port} ANTHROPIC_AUTH_TOKEN=stand-in`,
      'DISABLE_AUTOUPDATER=1 CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1',
      `${sh(binary)} --strict-mcp-config --setting-sources project,local --model haiku --permission-mode default`].join(' '), ''].join('\n'), { mode: 0o700 });
  const env = plainEnv();
  const sock = path.join(dir, `t${width}`);
  const tmux = (...a) => execFileSync(TMUX, ['-S', sock, ...a], { encoding: 'utf8', env, timeout: 15000, stdio: ['ignore', 'pipe', 'pipe'] });
  let seen = '';                    // the last look, kept for a run that ends half way
  const draw = () => (seen = tmux('capture-pane', '-p', '-t', 'r'));
  const key = async (k) => { tmux('send-keys', '-t', 'r', k); await sleep(700); };
  // Up: our own words are there and three looks in a row agree (a tool's own row names the file before its prompt is drawn).
  const settle = async (ready, ms) => {
    let last = null;
    let same = 0;
    for (const until = Date.now() + ms; Date.now() < until; await sleep(700)) {
      const t = draw();
      same = last !== null && still(t) === still(last) ? same + 1 : 0;
      if (same >= 2 && ready(t)) return { text: t, came: true };
      last = t;
    }
    return { text: last || '', came: false };
  };
  const got = [];
  const rest = (why) => { for (const id of Object.keys(all)) if (!got.some((g) => g.id === id)) got.push({ id, width, text: seen, came: false, pressed: null, why }); return got; };
  const model = await standin.start(Object.fromEntries(Object.entries(all).map(([k, s]) => [k, s.call])));
  try {
    writeStart();
    tmux('-f', '/dev/null', 'new-session', '-d', '-s', 'r', '-x', String(width), '-y', String(ROWS), '-c', work, start);
    const trust = await settle((t) => wordsUp(t, TRUST.words) && /\S/.test(t), 45000);
    got.push({ id: 'trust', width, ...trust, pressed: null });
    if (!trust.came) return rest('the folder question before it never came');
    for (let i = 0; i < 6 && !/❯\s*(?:\d\.\s*)?Yes/.test(draw()); i += 1) await key('Down');
    await key('Enter');
    const idle = await settle(atRest, 30000);
    if (!idle.came) throw new Error('its input line never came after the folder question');
    for (const [id, s] of Object.entries(all)) {
      tmux('send-keys', '-t', 'r', '-l', `SCREEN ${id}`);
      await sleep(500);
      await key('Enter');
      const r = await settle((t) => wordsUp(only(t), s.words) && model.asked.some((a) => a.name === id && a.offered) && !model.results.has(id), 25000);
      const asked = model.asked.find((a) => a.name === id);
      const one = { id, width, ...r, pressed: null, why: r.came ? null : !asked ? 'the typed line never reached the model' : !asked.offered ? `this version does not offer the tool ${asked.tool}` : model.results.has(id) ? 'Claude Code answered it without asking' : 'its words were not on the screen' };
      let k = null;
      try { k = r.came && s.key ? s.key(r.text, readers) : null; } catch { /* judge says it: the reader fell over this drawing */ }
      if (k) {
        await key(k);
        for (let i = 0; i < 20 && !model.results.has(id) && !(i > 3 && atRest(draw())); i += 1) await sleep(500);
        // Measured on 2.1.345: a plain No stops the turn, and the refusal is only told with the next typed line.
        if (!model.results.has(id) && atRest(draw())) {
          tmux('send-keys', '-t', 'r', '-l', 'carry on');
          await sleep(500);
          await key('Enter');
          for (let i = 0; i < 20 && !model.results.has(id); i += 1) await sleep(500);
        }
        const res = model.results.get(id);
        one.pressed = { key: k, ok: Boolean(res) && s.landed(res), got: res ? res.text.slice(0, 200) : 'nothing came back' };
      }
      for (let i = 0; i < 4 && !atRest(draw()); i += 1) await key('Escape');
      got.push(one);
    }
    return got;
  } catch (e) {
    if (!got.length) throw e;         // it never started
    // It ended or got stuck half way: keep what was drawn, and say of the rest why it is not known.
    return rest(e.message.split('\n')[0]);
  } finally {
    try { killServerAt(TMUX, sock, { env, timeout: 15000, stdio: 'ignore' }); } catch { /* it never started, or is gone */ }
    await model.stop();
  }
}

const readersOf = (root = path.join(__dirname, '..')) => ({ status: require(path.join(root, 'engine', 'status')), chat: require(path.join(root, 'engine', 'chat')) });
/** The job's readers: today's main, unpacked into `dir`. The checkout the job runs from is nobody's to keep current (119
 *  commits behind when this was written), and old readers would judge a new version wrongly both ways. */
function mainReaders(dir, repo = path.join(__dirname, '..'), at = 'refs/remotes/origin/main') {
  const git = (...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8', timeout: 120000, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  if (at.startsWith('refs/remotes/')) git('-c', 'gc.auto=0', 'fetch', '-q', 'origin', 'main');
  const commit = git('rev-parse', '--verify', at + '^{commit}');
  const root = path.join(dir, 'kosmos');
  fs.mkdirSync(root, { recursive: true });
  git('archive', '--format=tar', '-o', path.join(dir, 'kosmos.tar'), commit, 'engine', 'package.json');
  execFileSync('/usr/bin/tar', ['-xf', path.join(dir, 'kosmos.tar'), '-C', root], { timeout: 120000, stdio: ['ignore', 'ignore', 'pipe'] });
  return { ...readersOf(root), commit: commit.slice(0, 10) };
}

/** What is wrong with each drawn screen. { id, width, title, fixture, text, came, bad: [..] } */
function judge(got, readers) {
  const all = { trust: TRUST, ...screens('/private/tmp/x/bakery-files') };
  return got.map((g) => {
    const s = all[g.id];
    let bad = [];
    try { if (g.came) bad = s.judge(readers, g.text); } catch (e) { bad = ['the reader fell over it: ' + e.message.split('\n')[0]]; }
    if (g.came && !bad.length && s.key && !g.pressed) bad.push('no key could be chosen for it');
    if (g.pressed && !g.pressed.ok) bad.push(`pressing ${g.pressed.key} did not do what its button says (${g.pressed.got})`);
    return { ...g, title: s.title, fixture: s.fixture, bad };
  });
}

/** The controls: kept captures must read, and the same ones broken must not. Returns what did not hold. */
function controls(readers, dir = path.join(__dirname, '..', 'test-support', 'claude-screens')) {
  const all = screens('/private/tmp/x/bakery-files');
  const bad = [];
  const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
  const q = read('question-menu-2.1.345.txt');
  const m = readers.status.claudeQuestionMenu(q);
  if (!m || m.options.length < 2) bad.push('a kept question no longer reads');
  const broken = q.replace(/^(\s*)(❯?\s*)(\d)\. /gm, '$1$2($3) ').replace(/to navigate/, 'to move');
  if (!all.question.judge(readers, broken).length) bad.push('a broken question still passes');
  const p = read('permission-prompt-bash-2.1.345.txt');
  if (!readers.status.claudePermissionPrompt(p)) bad.push('a kept permission prompt no longer reads');
  if (!all.command.judge(readers, p.replace(/Do you want to proceed\?/, 'Go on?').replace(/^(\s*❯?\s*)(\d)\. /gm, '$1($2) ')).length) bad.push('a broken permission prompt still passes');
  return bad;
}

const fixtureName = (r, version) => `${r.fixture}${r.width === 80 ? '' : `-${r.width}cols`}-${version}.txt`;
// The run's own folder name is the same length every time, so two versions' drawings can be compared.
const tidy = (t) => String(t).replace(/claude-redraw-\w{6}/g, 'claude-redraw-folder').replace(/[ \t]+$/gm, '').replace(/^\n+/, '').replace(/\s*$/, '\n');

/** The last passed drawing and the new one beside each other, changed rows marked. */
function sideBySide(was, now, width) {
  const a = only(tidy(was)).trimEnd().split('\n');
  const b = only(tidy(now)).trimEnd().split('\n');
  const rows = [`  ${'BEFORE'.padEnd(width)} | NOW`];
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const [x, y] = [a[i] || '', b[i] || ''];
    rows.push(`${x.trim() === y.trim() ? ' ' : '*'} ${x.padEnd(width)} | ${y}`);
  }
  return rows.join('\n') + '\n';
}

/** 'read' only when every screen came at every width, read, and did what its buttons say. Anything missing is no pass. */
function verdict(judged, widths = WIDTHS) {
  if (judged.some((r) => r.came && r.bad.length)) return 'unread';
  const ids = ['trust', ...Object.keys(screens('/x'))];
  const good = (id, w) => judged.filter((r) => r.id === id && r.width === w && r.came === true && r.bad.length === 0).length === 1;
  return widths.every((w) => ids.every((id) => good(id, w))) ? 'read' : 'incomplete';
}

/** Two drawings of one version: a screen is bad only when it was bad both times, so a slow moment is not a redraw. */
const both = (first, second) => second.map((r) => {
  const was = first.find((x) => x.id === r.id && x.width === r.width);
  return r.bad.length && !(was && was.bad.length) ? { ...r, bad: [], came: false, why: 'it read once and not the second time: ' + r.bad.join('; ') } : r;
});

/** Run one version. { version, result, screens } ; throws when it could not run at all. */
async function runVersion(version, { binary = null, get = fetch, readersIn = mainReaders, widths = WIDTHS } = {}) {
  if (!isVersion(version)) throw new Error('not a version: ' + version);
  sweep();
  const dir = live = fs.mkdtempSync(path.join(TMP, 'claude-redraw-'));
  try {
    fs.writeFileSync(path.join(dir, 'pid'), String(process.pid));
    const readers = readersIn(dir);
    const held = controls(readers);
    if (held.length) throw new Error('its own controls did not hold: ' + held.join('; '));
    const bin = binary || await download(version, dir, get);
    signed(bin);
    const says = execFileSync(bin, ['--version'], { encoding: 'utf8', timeout: 60000, env: { PATH: process.env.PATH, HOME: dir, CLAUDE_CONFIG_DIR: dir, DISABLE_AUTOUPDATER: '1' } }).trim();
    if (says.split(/\s/)[0] !== version) throw new Error(`the build says it is ${says.slice(0, 40)}, not ${version}`);
    const once = async () => {
      const got = [];
      for (const width of widths) {
        got.push(...await drive({ binary: bin, dir, width, readers }));
        fs.rmSync(path.join(dir, String(width)), { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });   // a second go starts as new
      }
      return judge(got, readers);
    };
    let judged = await once();
    if (verdict(judged, widths) === 'unread') judged = both(judged, await once());
    return { version, result: verdict(judged, widths), screens: judged, commit: readers.commit || null };
  } finally {
    // A folder that will not go is left to the next turn's sweep: it must not take a finished result with it.
    try { clear(dir); } catch (e) { log('a run\'s folder is still there: ' + String(e.message).split('\n')[0]); }
    live = null;
  }
}

/* ---------- keeping and saying ---------- */
const stateDir = () => process.env.CLAUDE_REDRAW_STATE || path.join(os.homedir(), '.local', 'state', 'claude-redraw');
function readState({ look = false } = {}) {   // look: for a reader that writes nothing back, so a damaged one stays for the job to say
  const file = path.join(stateDir(), 'state.json');
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return { versions: {} }; throw e; }
  try {
    const s = JSON.parse(raw);
    if (s && typeof s === 'object' && s.versions && typeof s.versions === 'object') return s;
  } catch { /* said below */ }
  if (look) return { versions: {} };
  fs.renameSync(file, file + '.damaged');
  return { versions: {}, unsaid: [{ at: Date.now(), text: `its own memory was damaged and it starts again, so a message may have been lost. The damaged file: ${file}.damaged` }] };
}
function writeState(s) {
  fs.mkdirSync(stateDir(), { recursive: true });
  const tmp = path.join(stateDir(), `state.json.${process.pid}`);
  fs.writeFileSync(tmp, JSON.stringify(s, null, 1));
  fs.renameSync(tmp, path.join(stateDir(), 'state.json'));
}

/* kosmos#10781 slice 2b: the version boards may hold their own Claude Code at, {"version":"x.y.z"} and nothing else
   (a board takes the checksum from Anthropic's manifest): the newest version that was once the installer's current one
   (seen by this watch, so not before it ran) and whose full run read every screen, never an npm-only build, taken
   from this watch's own record on every turn. The release promote publishes it (kosmos#11337) and refuses a lower one. */
const passedFile = () => path.join(stateDir(), 'claude-passed.json');
function passedVersion(state) {
  const read = Object.entries((state && state.versions) || {}).filter(([v, r]) => isVersion(v) && r && r.result === 'read' && r.installer === true).map(([v]) => v).sort(cmp);
  return read.length ? read[read.length - 1] : null;
}
function writePassed(state) {
  const v = passedVersion(state);
  if (!v) { if (fs.existsSync(passedFile())) log('no passed version the installer served is in the record; claude-passed.json left as it is'); return null; }
  const want = JSON.stringify({ version: v }) + '\n';
  let had = null;
  try { had = fs.readFileSync(passedFile(), 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (had === want) return v;
  if (had !== null) {
    let was = null;
    try { was = JSON.parse(had).version; } catch { /* not a version: said as it was */ }
    log(`claude-passed.json said ${JSON.stringify(had.slice(0, 80))}; written again as ${v}${isVersion(was) && cmp(v, was) < 0 ? ' (OLDER than it said: the promote refuses a lower one)' : ''}`);
  }
  fs.mkdirSync(stateDir(), { recursive: true });
  const tmp = `${passedFile()}.${process.pid}`;   // per process, like state.json's: a lock taken over as stale can overlap a long turn
  try { fs.writeFileSync(tmp, want); fs.renameSync(tmp, passedFile()); } finally { fs.rmSync(tmp, { force: true, recursive: true }); }
  return v;
}

/** Keep each drawing under its fixture name, and, for one that does not read, a file with the last one that did beside it. */
function keep(run, state, folder = 'captures') {
  const dir = path.join(stateDir(), folder, run.version);
  fs.mkdirSync(dir, { recursive: true });
  const reads = state.reads = state.reads || {};          // screen and width -> the newest version that read
  for (const r of run.screens) {
    const at = `${r.id}-${r.width}`;
    r.file = path.join(dir, fixtureName(r, run.version));
    fs.writeFileSync(r.file, tidy(r.text));
    if (r.came && !r.bad.length) { if (run.result === 'read' && (!reads[at] || cmp(run.version, reads[at]) > 0)) reads[at] = run.version; continue; }
    const was = r.came && reads[at] !== run.version ? reads[at] : null;
    const old = was && path.join(stateDir(), 'captures', was, fixtureName(r, was));
    if (!old || !fs.existsSync(old)) continue;
    r.was = was;
    r.beside = r.file.replace(/\.txt$/, '.beside.txt');
    fs.writeFileSync(r.beside, sideBySide(fs.readFileSync(old, 'utf8'), r.text, r.width));
  }
  return dir;
}

function messageFor(run, where) {
  const bad = run.screens.filter((r) => r.bad.length);
  const gone = run.screens.filter((r) => !r.came);
  const total = run.screens.length;
  // One line per screen; widths that fail in the same way share it.
  const lines = (list, why) => {
    const by = new Map();
    for (const r of list) { const k = `${r.title}: ${why(r)}`; by.set(k, [...(by.get(k) || []), r.width]); }
    return [...by].map(([k, w]) => `- ${k} (${w.join(' and ')} columns)`);
  };
  if (run.commit) where += `; read with Kosmos at ${run.commit}`;
  const out = [];
  if (bad.length) {
    out.push(`Claude Code ${run.version} draws ${bad.length} of ${total} screens in a way Kosmos does not read (${where}).`, ...lines(bad, (r) => r.bad.join('; ')));
    const first = bad.find((r) => r.beside) || bad[0];
    /* No drawing in the message itself: it holds a prompt's own words, and claude-msg, seeing them in the reader's window,
       takes a prompt to be open there and never presses Enter (measured: pasted, not sent). */
    out.push('', first.beside ? `${first.title}: ${first.was} beside ${run.version}, changed rows marked *: ${first.beside}` : `${first.title}, as ${run.version} draws it (no earlier drawing that read is kept): ${first.file}`);
  }
  if (gone.length) out.push(...(out.length ? [''] : []), `Claude Code ${run.version} (${where}): ${gone.length} of ${total} screens never came up, so nothing is known about them. This is not a pass.`, ...lines(gone, (r) => r.why || 'it was not drawn'));
  out.push('', `All drawings, named for test-support/claude-screens, with a .beside.txt for each changed one: ${path.dirname(run.screens[0].file)}`, `After a fix: node tools/claude-redraw.js --run ${run.version}`);
  return out.join('\n');
}

// What claude-msg answers when it pasted nothing: wrong call, no such pane, busy lock, the window is asking something, a wrong sender.
const UNPASTED = [1, 2, 3, 5, 6, 9];
/* Who is told. The two names here are what counts, unless the two variables are set: --install writes them into the job's
   plist, and --check-alive, run by another job, uses them too. The second reader gets a message only when the first has
   not answered it with --seen within the hour, or could not be reached for that long. */
const reader = () => process.env.CLAUDE_REDRAW_TO || 'pigeonpete:0.0';
const backup = () => (process.env.CLAUDE_REDRAW_BACKUP === undefined ? 'claudebot-discord:0.0' : process.env.CLAUDE_REDRAW_BACKUP);
const seenFile = () => path.join(stateDir(), 'seen.json');
const seenIds = () => { try { return new Set(JSON.parse(fs.readFileSync(seenFile(), 'utf8')).ids); } catch { return new Set(); } };   // unreadable: not answered
function noteSeen(id) {
  fs.mkdirSync(stateDir(), { recursive: true });
  const tmp = `${seenFile()}.${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify({ ids: [...seenIds(), id].slice(-200) }));
  fs.renameSync(tmp, seenFile());
}
const newId = () => crypto.randomBytes(3).toString('hex');
const answerWith = (id) => `node ${path.resolve(__filename)} --seen ${id}`;
const asking = (m) => (backup() ? `${m.text}\n\nRead it? Say so, or it goes to ${backup()} in an hour: ${answerWith(m.id)}` : m.text);
const passedOn = (m) => `${reader()} has not answered this, or could not be reached, so it comes to you. ${m.text}\n\nRead it? ${answerWith(m.id)}`;
/** Send one message. True when it is known to be in the reader's window, null when nothing was pasted, false when part may have been. */
function say(text, to = reader()) {
  const cmd = process.env.CLAUDE_REDRAW_MSG_CMD;
  if (process.env.NODE_TEST_CONTEXT && !cmd) return false;
  // claude-msg refuses without $TMUX, which a launchd job never has: the default server's socket, as gap-alarm.js does.
  const tmux = process.env.TMUX || `${process.env.TMUX_TMPDIR || '/tmp'}/tmux-${process.getuid ? process.getuid() : 0}/default,0,0`;
  try {
    execFileSync(cmd || path.join(os.homedir(), '.claude', 'scripts', 'claude-msg'), [to, '-'],
      { input: 'claude-redraw (automated, kosmos#10779): ' + text + '\n', timeout: 120000, stdio: ['pipe', 'ignore', 'inherit'], env: { ...process.env, TMUX: tmux } });
    return true;
  } catch (e) {
    if (e.status === 7) return true;   // pasted and not yet submitted: sending again would paste it twice
    log('a message did not go: ' + String(e.message).split('\n')[0]);
    return UNPASTED.includes(e.status) || e.code === 'ENOENT' ? null : false;
  }
}

const log = (...a) => { if (!process.env.NODE_TEST_CONTEXT) console.log(new Date().toISOString(), ...a); };

/** One at a time: the job and a run by hand share one memory. Returns the release, or null when another holds it. */
function lock(now = Date.now()) {
  const file = path.join(stateDir(), 'lock');
  fs.mkdirSync(stateDir(), { recursive: true });
  for (let i = 0; i < 2; i += 1) {
    try { fs.writeFileSync(file, String(process.pid), { flag: 'wx' }); return () => { try { if (fs.readFileSync(file, 'utf8') === String(process.pid)) fs.rmSync(file); } catch { /* gone already */ } }; } catch (e) { if (e.code !== 'EEXIST') throw e; }
    let pid = 0;
    let age = 0;
    try { pid = Number(fs.readFileSync(file, 'utf8')); age = now - fs.statSync(file).mtimeMs; } catch { continue; }
    if (pid > 0 ? !gone(pid) && age < STALE : age < 60000) return null;
    fs.rmSync(file, { force: true });
  }
  return null;
}

/** One turn of the job. A message is written down before it is sent, so a turn cut off anywhere repeats it and never loses it. */
async function tick({ now = Date.now(), lookFn = look, runFn = runVersion, sayFn = say } = {}) {
  const began = Date.now();
  const state = readState();
  const tell = (text) => { (state.unsaid = state.unsaid || []).push({ id: newId(), at: now, text }); writeState(state); };
  // A try that may have pasted the text is repeated after an hour, and after 12 from the third on; each message and reader
  // has its own wait, so an old one never holds up a new one. One that pasted nothing is tried on the next turn.
  const give = (m, k, text, to) => {   // one try to give `m` to one reader; `k` keeps the two readers' waits apart
    if (now < (m['after' + k] || 0)) return false;
    const went = to ? sayFn(text, to) : sayFn(text);
    if (went !== null && !m.tried) m.tried = now + (Date.now() - began);
    if (went === false) {
      m['fails' + k] = (m['fails' + k] || 0) + 1;
      m['after' + k] = now + (m['fails' + k] < 3 ? 1 : 12) * HOUR;
    }
    return went;
  };
  const send = () => {
    const seen = seenIds();
    state.unsaid = (state.unsaid || []).filter((m) => !seen.has(m.id));   // an uncertain try can have arrived after all
    state.open = (state.open || []).filter((m) => !seen.has(m.id));
    if (state.unsaid.some((m) => !m.id)) {       // from before there were ids; kept first, as the text names it
      for (const m of state.unsaid) m.id = m.id || newId();
      writeState(state);
    }
    for (const m of [...state.unsaid]) {
      const went = give(m, '', m.passed ? m.text : asking(m));
      if (went) {
        state.unsaid = state.unsaid.filter((x) => x !== m);
        if (backup() && !m.passed) state.open.push(m);
      }
      writeState(state);
      if (went === null) break;      // the window takes nothing now, so not the others either
    }
    // Not answered, or not delivered, for an hour: the second reader gets it, once.
    for (const m of backup() ? [...state.unsaid.filter((x) => !x.passed), ...state.open] : []) {
      if (now - (m.tried || m.at) < ANSWER) continue;
      if (give(m, '2', passedOn(m), backup())) { m.passed = true; state.open = state.open.filter((x) => x !== m); }
      writeState(state);
    }
    return !state.unsaid.length;
  };
  state.lastTick = now;
  state.firstTick = state.firstTick || now;
  writeState(state);
  send();
  let code = 0;
  let out = null;
  try { out = await lookFn(); } catch (e) {
    const since = state.lastLook || state.firstTick;
    log('could not look:', e.message);
    code = 2;
    if (now - since >= BLIND && now - (state.blindSaid || 0) >= BLIND) {
      state.blindSaid = now;
      tell(`COULD NOT LOOK for ${Math.floor((now - since) / HOUR)} hours, so a new Claude Code may be out that nobody has checked. Last reason: ${e.message}`);
    }
  }
  if (out) {
    state.lastLook = now;
    delete state.blindSaid;
    state.out = out;
    if (out.odd && out.odd !== state.odd) tell(`cannot run a Claude Code that is out under a name it does not know (${out.odd}), so nobody checks that one. The others are checked as always.`);
    state.odd = out.odd;
    for (const v of Object.values(out).filter(isVersion)) state.versions[v] = { first: now, ...state.versions[v], seen: now };
    if (isVersion(out.installer)) state.versions[out.installer].installer = true;   // kosmos#10781: only a version the installer has once served is passed to boards
  }
  const due = out ? toRun(out, state, now) : [];
  if (out && !due.length) log(`nothing new: the installer serves ${out.installer}, npm has ${out.latest} and ${out.next}`);
  for (const v of due) {
    const rec = state.versions[v];
    const where = out.installer === v ? 'the installer already serves it' : 'the installer serves ' + out.installer;
    // Said after the third try that came to nothing, whatever the reason, and again while it lasts.
    const failed = (text) => {
      log(`${v}: ${text.split('\n')[0]} (try ${rec.tries})`);
      code = 2;
      if (rec.tries >= TRIES && now - (rec.said || 0) >= (rec.tries > MANY ? 4 * AGAIN : AGAIN)) { rec.said = now; tell(text); }
    };
    const none = (why) => `COULD NOT RUN Claude Code ${v} (${where}) in ${rec.tries} tries, so nobody knows yet whether Kosmos reads its screens. This is not a pass. Reason: ${why}`;
    if (rec.running) { delete rec.running; failed(none('the run was cut off before it ended')); }
    if (rec.tries >= TRIES && now - rec.tried < (rec.tries >= MANY ? 12 : 1) * HOUR) { code = 2; log(`${v}: still not run, ${rec.tries} tries; it is tried again later`); continue; }
    Object.assign(rec, { tries: (rec.tries || 0) + 1, tried: now, running: true });
    writeState(state);              // a run that dies half way is seen on the next turn
    try {
      const run = await runFn(v);
      keep(run, state);
      delete rec.running;
      if (run.result === 'read') {
        Object.assign(rec, { result: 'read', at: now });
        log(`${v}: all ${run.screens.length} screens read (${where})`);
      } else if (run.result === 'unread') {
        Object.assign(rec, { result: 'unread', at: now, bad: run.screens.filter((r) => r.bad.length).map((r) => `${r.id}-${r.width}`) });
        tell(messageFor(run, where));   // written down in the same write as the result
        log(`${v}: NOT READ: ${rec.bad.join(', ')}`);
        code = code || 1;
      } else failed(messageFor(run, where));
    } catch (e) {
      delete rec.running;
      delete rec.result;
      if (e.unserved && (now - rec.first < UNSERVED || !Object.values(out).includes(v))) {   // a little early, or withdrawn before anybody got it
        rec.tries -= 1; log(`${v}: announced, not there to download yet`); } else failed(none(e.message));
    }
    writeState(state);
  }
  try { writePassed(state); delete state.passedFails; delete state.passedSaid; } catch (e) {
    log('could not write claude-passed.json:', e.message);
    code = code || 2;
    state.passedFails = (state.passedFails || 0) + 1;
    if (state.passedFails >= TRIES && now - (state.passedSaid || 0) >= AGAIN) { state.passedSaid = now; tell(`could not write ${passedFile()} for ${state.passedFails} turns in a row (${e.message}), so the release cannot publish a newer passed Claude Code version until it is fixed.`); }
  }
  if (!send()) code = 2;
  state.lastDone = now + (Date.now() - began);             // what --check-alive goes by: a turn that began and died is not a living watch
  writeState(state);
  return code;
}

/** For another job. A watch that stopped, or that looks and never succeeds, must not read as "nothing new". */
function alive(now = Date.now()) {
  let s = null;
  try { s = JSON.parse(fs.readFileSync(path.join(stateDir(), 'state.json'), 'utf8')); } catch (e) { if (e.code !== 'ENOENT') return 'the Claude Code screen watch has a damaged memory: ' + e.message; }   // left as it is: its next turn says it too
  if (!s || !s.lastTick) return 'the Claude Code screen watch has never run';
  const done = s.lastDone || s.firstTick || s.lastTick;
  if (now - done > STALE) return `the Claude Code screen watch stopped: no turn of it has ended for ${Math.floor((now - done) / HOUR)} hours`;
  if (s.lastTick - (s.lastLook || s.firstTick || s.lastTick) > BLIND + STALE) return 'the Claude Code screen watch runs but has not been able to look for over a day';
  const unsaid = [...(s.unsaid || []), ...(s.open || [])].filter((m) => !seenIds().has(m.id)).sort((a, b) => a.at - b.at);   // `open`: not answered, and the second reader not reached
  if (unsaid.some((m) => now - m.at > STALE)) return `the Claude Code screen watch has had ${unsaid.length === 1 ? 'a message' : unsaid.length + ' messages'} nobody has answered or it could not send for ${Math.floor((now - unsaid[0].at) / HOUR)} hours: ${unsaid.map((m) => m.text.split('\n')[0]).join(' | ')}`;
  return null;
}

/** What --check-alive does. The same problem is said every ALIVE_QUIET at most, however often another job asks; its hours
 *  do not make it a new one. Back in order, the next problem is said at once. Nothing said is nothing remembered. */
const ALIVE_QUIET = 6 * HOUR;
function checkAlive({ now = Date.now(), sayFn = say, noticeFn = notice } = {}) {
  const file = path.join(stateDir(), 'alive-said.json');
  const problem = alive(now);
  if (!problem) { fs.rmSync(file, { force: true }); return null; }
  const what = problem.replace(/\d+/g, '#');
  let last = null;
  try { last = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* nothing said yet */ }
  const remember = (x) => { try { fs.mkdirSync(stateDir(), { recursive: true }); fs.writeFileSync(file, JSON.stringify(x)); } catch (e) { log('could not remember what was said: ' + e.message); } };
  if (last && last.what === what && now - last.at >= 0 && now - last.at < ALIVE_QUIET) {
    // An uncertain try with the second reader is repeated once, not every hour.
    if (backup() && last.id && !last.passed && (last.fails || 0) < 2 && now - last.at >= ANSWER && !seenIds().has(last.id)) {
      const went = sayFn(passedOn({ id: last.id, text: problem }), backup());
      if (went !== null) remember(went ? { ...last, passed: true } : { ...last, fails: (last.fails || 0) + 1 });
    }
    return problem;
  }
  const m = { id: newId(), text: problem };
  if (sayFn(asking(m)) || noticeFn(problem)) remember({ what, at: now, id: m.id });
  else if (backup() && sayFn(passedOn(m), backup())) remember({ what, at: now, id: m.id, passed: true });   // nobody else could be told
  return problem;
}

/** The other way to say it, for --check-alive only: the room, when the window cannot be reached. */
function notice(text) {
  if (process.env.NODE_TEST_CONTEXT) return false;
  try { execFileSync(path.join(os.homedir(), '.local', 'share', 'kosmos', 'bin', 'kosmos'), ['notice', '--from', 'claude-redraw', '--stdin', 'fleetbuilders'], { input: text + '\n', timeout: 60000, stdio: ['pipe', 'ignore', 'inherit'] }); return true; } catch { return false; }   // printed by the caller, and it exits 1
}

/* ---------- the job ---------- */
const xml = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function plist({ node = fs.existsSync('/opt/homebrew/bin/node') ? '/opt/homebrew/bin/node' : process.execPath, script = path.resolve(__filename), home = os.homedir() } = {}) {
  const out = path.join(home, 'Library', 'Logs', 'kosmos', 'claude-redraw.log');
  const s = (v) => '<string>' + xml(v) + '</string>';
  return ['<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">', '<dict>',
    '  <key>Label</key>' + s(LABEL),
    '  <key>ProgramArguments</key><array>' + s(node) + s(script) + '</array>',
    '  <key>EnvironmentVariables</key><dict><key>PATH</key>' + s('/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin')
      + '<key>CLAUDE_REDRAW_TO</key>' + s(reader()) + '<key>CLAUDE_REDRAW_BACKUP</key>' + s(backup()) + '</dict>',
    '  <key>StartInterval</key><integer>900</integer>',
    '  <key>RunAtLoad</key><true/>',
    '  <key>StandardOutPath</key>' + s(out),
    '  <key>StandardErrorPath</key>' + s(out),
    '</dict>', '</plist>', ''].join('\n');
}
function install() {
  const dir = process.env.AGENT_WORKFORCE_LAUNCH || path.join(os.homedir(), 'Library', 'LaunchAgents');
  if (process.env.NODE_TEST_CONTEXT && !process.env.AGENT_WORKFORCE_LAUNCH) throw new Error('refusing to install into the real LaunchAgents under test');
  const here = path.join(__dirname, '..');
  const git = (...a) => execFileSync('git', ['-C', here, ...a], { encoding: 'utf8' }).trim();
  if (git('rev-parse', '--absolute-git-dir') !== path.resolve(here, git('rev-parse', '--git-common-dir'))) throw new Error('refusing to install from a linked worktree; run it from the main checkout');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, LABEL + '.plist');
  fs.writeFileSync(file, plist());
  if (process.env.AGENT_WORKFORCE_LAUNCH) return file;   // a sandbox: written, not loaded
  fs.mkdirSync(path.join(os.homedir(), 'Library', 'Logs', 'kosmos'), { recursive: true });
  const uid = String(process.getuid());
  try { execFileSync('launchctl', ['bootout', `gui/${uid}/${LABEL}`], { stdio: 'ignore' }); } catch { /* not loaded yet */ }
  execFileSync('launchctl', ['bootstrap', `gui/${uid}`, file], { stdio: 'inherit' });
  return file;
}

async function main(argv) {
  if (argv[0] === '--plist') { process.stdout.write(plist()); return 0; }
  if (argv[0] === '--install') { console.log(install()); return 0; }
  if (argv[0] === '--check-alive') { const p = checkAlive(); if (p) console.log(p); return p ? 1 : 0; }
  if (argv[0] === '--seen' && /^[0-9a-f]{6}$/.test(argv[1] || '')) { noteSeen(argv[1]); console.log(`noted: ${argv[1]} is answered`); return 0; }
  if (argv.length && argv[0] !== '--run') { console.error('usage: node tools/claude-redraw.js [--run <version> | --check-alive | --seen <id> | --plist | --install]'); return 2; }
  const free = lock();
  if (!free) { console.log('another run is going on; this one did nothing'); return argv.length ? 2 : 0; }
  const stop = () => { if (live) { try { clear(live); } catch { /* the next run sweeps it */ } } free(); process.exit(2); };
  for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(sig, stop);
  try {
    if (!argv.length) { sweep(); return await tick(); }
    const i = argv.indexOf('--binary');
    const run = await runVersion(argv[1], { binary: i > 0 ? argv[i + 1] : null, readersIn: () => readersOf() });
    keep(run, readState({ look: true }), 'by-hand');
    for (const r of run.screens) console.log(`${r.came ? (r.bad.length ? 'NOT READ' : 'reads   ') : 'NO SCREEN'}  ${String(r.width).padStart(3)}  ${r.title}${r.pressed ? `; pressed ${r.pressed.key}: ${r.pressed.ok ? 'right' : 'WRONG'}` : ''}${r.came ? '' : '; ' + r.why}`);
    if (run.result !== 'read') console.log('\n' + messageFor(run, 'run by hand'));
    return run.result === 'read' ? 0 : run.result === 'unread' ? 1 : 2;
  } finally { free(); }
}

if (require.main === module) {
  main(process.argv.slice(2)).then((c) => { process.exitCode = c; }, (e) => { console.error('claude-redraw: could not run: ' + e.message); process.exitCode = 2; });
}

module.exports = { passedVersion, writePassed, passedFile, look, toRun, download, judge, verdict, both, say, noteSeen, lock, sweep, clear, signed, mainReaders, readersOf, controls, keep, messageFor, sideBySide, runVersion, tick, alive, checkAlive, plist, install, readState, writeState, fixtureName, tidy, WIDTHS };
