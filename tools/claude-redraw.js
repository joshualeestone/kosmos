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
 *   node tools/claude-redraw.js --run <v>    run one version now and print the result; sends nothing
 *   node tools/claude-redraw.js --check-alive   for another job: says so when the last good look is over 3 hours old
 *   node tools/claude-redraw.js --plist      print the LaunchAgent plist (every 15 minutes) for this checkout
 *   node tools/claude-redraw.js --install    write and load it; from the main checkout only
 *
 * SILENCE IS NOT A PASS. Four results, each with its own words: every screen reads; a screen no longer reads; a screen
 * never came; could not run. A version is marked passed only after a full run in which every screen came and read, and in
 * which the controls below held. Exit: 0 all read or nothing new, 1 a screen no longer reads, 2 anything else.
 *
 * WHAT IT CANNOT SEE: a screen Claude Code's server switches on for an account with no new version.
 *
 * The readers are those of the checkout it runs from. SEAMS (tests): CLAUDE_REDRAW_STATE, CLAUDE_REDRAW_MSG_CMD,
 * CLAUDE_REDRAW_TO, and the arguments of the functions exported below. Under the test runner nothing is sent. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const standin = require('./lib/claude-redraw-standin');
const { screens, TRUST, wordsUp } = require('./lib/claude-redraw-screens');

const LABEL = 'com.kosmos.claude-redraw';
const BASE = 'https://downloads.claude.ai/claude-code-releases';
const TAGS = 'https://registry.npmjs.org/-/package/@anthropic-ai/claude-code/dist-tags';
const WIDTHS = [80, 44];
const ROWS = 50;
const HOUR = 3600 * 1000;
const TRIES = 3;                  // a run that could not finish is tried this often before it is said
const AGAIN = 6 * HOUR;           // and then said again this often while it lasts
const BLIND = 24 * HOUR;          // "could not look" is an alarm of its own after this long
const STALE = 3 * HOUR;           // --check-alive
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
  for (const [k, v] of Object.entries(out)) if (!isVersion(v)) throw new Error(`${k} is not a version: ${JSON.stringify(String(v)).slice(0, 60)}`);
  return out;
}

/** The versions still to run, oldest first: those out now, newer than the newest one already judged. */
function toRun(out, state) {
  const done = Object.keys(state.versions || {}).filter((v) => state.versions[v].result).sort(cmp);
  const top = done[done.length - 1];
  return [...new Set(Object.values(out))].filter((v) => !top || cmp(v, top) > 0).sort(cmp);
}

/* ---------- one version ---------- */
async function download(version, dir, get = fetch) {
  const plat = `${process.platform}-${process.arch}`;
  const m = await get(`${BASE}/${version}/manifest.json`, { signal: AbortSignal.timeout(20000) });
  if (!m.ok) throw new Error(`no build list for ${version} (${m.status})`);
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

// The empty input line: nothing is being asked.
const atRest = (t) => /^\s*❯\s*$/m.test(t);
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
  const model = await standin.start(Object.fromEntries(Object.entries(all).map(([k, s]) => [k, s.call])));
  const start = path.join(dir, String(width), 'start.sh');
  // Nothing of the caller's own Claude Code reaches this one: not its account, not its settings, not its session.
  fs.writeFileSync(start, ['#!/bin/bash',
    'for v in $(compgen -e); do case "$v" in CLAUDE*|ANTHROPIC*|AWS_*|GOOGLE_*|DISCORD_*) unset "$v";; esac; done',
    `export CLAUDE_CONFIG_DIR=${sh(cfg)} ANTHROPIC_BASE_URL=http://127.0.0.1:${model.port} ANTHROPIC_AUTH_TOKEN=stand-in`,
    'export DISABLE_AUTOUPDATER=1 CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1',
    `exec ${sh(binary)} --strict-mcp-config --setting-sources project,local --model haiku --permission-mode default`, ''].join('\n'), { mode: 0o700 });
  const env = { ...process.env, LANG: 'en_US.UTF-8' };
  delete env.TMUX;                // a set TMUX outranks everything but -S
  const tmux = (...a) => execFileSync(TMUX, ['-S', path.join(dir, `t${width}`), ...a], { encoding: 'utf8', env, timeout: 15000, stdio: ['ignore', 'pipe', 'pipe'] });
  const draw = () => tmux('capture-pane', '-p', '-t', 'r');
  const key = async (k) => { tmux('send-keys', '-t', 'r', k); await sleep(700); };
  // Up: our own words are there and two looks a second apart agree.
  const settle = async (ready, ms) => {
    let last = null;
    for (const until = Date.now() + ms; Date.now() < until; await sleep(700)) {
      const t = draw();
      if (t === last && ready(t)) return { text: t, came: true };
      last = t;
    }
    return { text: last || '', came: false };
  };
  const got = [];
  try {
    tmux('-f', '/dev/null', 'new-session', '-d', '-s', 'r', '-x', String(width), '-y', String(ROWS), '-c', work, start);
    const trust = await settle((t) => wordsUp(t, TRUST.words) && /\S/.test(t), 45000);
    got.push({ id: 'trust', width, ...trust, pressed: null });
    if (!trust.came) return got;
    for (let i = 0; i < 6 && !/❯\s*(?:\d\.\s*)?Yes/.test(draw()); i += 1) await key('Down');
    await key('Enter');
    const idle = await settle(atRest, 30000);
    if (!idle.came) throw Object.assign(new Error('its input line never came after the folder question'), { got });
    for (const [id, s] of Object.entries(all)) {
      tmux('send-keys', '-t', 'r', '-l', `SCREEN ${id}`);
      await sleep(500);
      await key('Enter');
      const r = await settle((t) => wordsUp(only(t), s.words) && model.asked.some((a) => a.name === id && a.offered) && !model.results.has(id), 25000);
      const asked = model.asked.find((a) => a.name === id);
      const one = { id, width, ...r, pressed: null, why: r.came ? null : !asked ? 'the typed line never reached the model' : !asked.offered ? `this version does not offer the tool ${asked.tool}` : model.results.has(id) ? 'Claude Code answered it without asking' : 'its words were not on the screen' };
      const k = r.came && s.key ? s.key(r.text, readers) : null;
      if (k) {
        await key(k);
        for (let i = 0; i < 6 && !model.results.has(id); i += 1) await sleep(500);
        // Measured on 2.1.345: a plain No stops the turn, and the refusal is only told with the next typed line.
        if (!model.results.has(id) && atRest(draw())) {
          tmux('send-keys', '-t', 'r', '-l', 'carry on');
          await sleep(500);
          await key('Enter');
          for (let i = 0; i < 14 && !model.results.has(id); i += 1) await sleep(500);
        }
        const res = model.results.get(id);
        one.pressed = { key: k, ok: Boolean(res) && s.landed(res), got: res ? res.text.slice(0, 200) : 'nothing came back' };
      }
      for (let i = 0; i < 4 && !atRest(draw()); i += 1) await key('Escape');
      got.push(one);
    }
    return got;
  } finally {
    try { tmux('kill-server'); } catch { /* it never started, or is gone */ }
    await model.stop();
  }
}

const readersOf = () => ({ status: require('../engine/status'), chat: require('../engine/chat') });

/** What is wrong with each drawn screen. { id, width, title, fixture, text, came, bad: [..] } */
function judge(got, readers) {
  const all = { trust: TRUST, ...screens('/private/tmp/x/bakery-files') };
  return got.map((g) => {
    const s = all[g.id];
    const bad = g.came ? s.judge(readers, g.text) : [];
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

/** Run one version. { result: 'read' | 'unread' | 'incomplete', screens } ; throws when it could not run at all. */
async function runVersion(version, { binary = null, get = fetch, readers = readersOf(), widths = WIDTHS } = {}) {
  if (!isVersion(version)) throw new Error('not a version: ' + version);
  const held = controls(readers);
  if (held.length) throw new Error('its own controls did not hold: ' + held.join('; '));
  const dir = fs.mkdtempSync('/private/tmp/claude-redraw-');   // short, and no user name in a capture
  try {
    const bin = binary || await download(version, dir, get);
    const says = execFileSync(bin, ['--version'], { encoding: 'utf8', timeout: 60000, env: { PATH: process.env.PATH, HOME: dir, CLAUDE_CONFIG_DIR: dir, DISABLE_AUTOUPDATER: '1' } }).trim();
    if (says.split(/\s/)[0] !== version) throw new Error(`the build says it is ${says.slice(0, 40)}, not ${version}`);
    const got = [];
    for (const width of widths) got.push(...await drive({ binary: bin, dir, width, readers }));
    const judged = judge(got, readers);
    const want = widths.length * (1 + Object.keys(screens('/x')).length);
    const result = judged.some((r) => r.bad.length) ? 'unread' : judged.length === want && judged.every((r) => r.came) ? 'read' : 'incomplete';
    return { version, result, screens: judged };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

/* ---------- keeping and saying ---------- */
const stateDir = () => process.env.CLAUDE_REDRAW_STATE || path.join(os.homedir(), '.local', 'state', 'claude-redraw');
function readState() {
  try { const s = JSON.parse(fs.readFileSync(path.join(stateDir(), 'state.json'), 'utf8')); return s && typeof s === 'object' ? { versions: {}, ...s } : { versions: {} }; } catch { return { versions: {} }; }
}
function writeState(s) {
  fs.mkdirSync(stateDir(), { recursive: true });
  const tmp = path.join(stateDir(), `state.json.${process.pid}`);
  fs.writeFileSync(tmp, JSON.stringify(s, null, 1));
  fs.renameSync(tmp, path.join(stateDir(), 'state.json'));
}

/** Keep each drawing under its fixture name, and, for one that does not read, a file with the last one that did beside it. */
function keep(run, state) {
  const dir = path.join(stateDir(), 'captures', run.version);
  fs.mkdirSync(dir, { recursive: true });
  const reads = state.reads = state.reads || {};          // screen and width -> the newest version that read
  for (const r of run.screens) {
    const at = `${r.id}-${r.width}`;
    r.file = path.join(dir, fixtureName(r, run.version));
    fs.writeFileSync(r.file, tidy(r.text));
    if (r.came && !r.bad.length) { if (!reads[at] || cmp(run.version, reads[at]) > 0) reads[at] = run.version; continue; }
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
  const out = [];
  if (bad.length) {
    out.push(`Claude Code ${run.version} draws ${bad.length} of ${total} screens in a way Kosmos does not read (${where}).`, ...lines(bad, (r) => r.bad.join('; ')));
    const first = bad.find((r) => r.beside) || bad[0];
    out.push('', first.beside ? `${first.title}, ${first.was} beside ${run.version}, changed rows marked *:` : `${first.title}, as ${run.version} draws it (no earlier drawing that read is kept):`,
      '', only(fs.readFileSync(first.beside || first.file, 'utf8')).split('\n').slice(0, 30).join('\n').trimEnd());
  }
  if (gone.length) out.push(...(out.length ? [''] : []), `Claude Code ${run.version} (${where}): ${gone.length} of ${total} screens never came up, so nothing is known about them. This is not a pass.`, ...lines(gone, (r) => r.why || 'it was not drawn'));
  out.push('', `All drawings, named for test-support/claude-screens, with a .beside.txt for each changed one: ${path.dirname(run.screens[0].file)}`, `After a fix: node tools/claude-redraw.js --run ${run.version}`);
  return out.join('\n');
}

/** Send one message. True only when the sender said it went. */
function say(text) {
  const cmd = process.env.CLAUDE_REDRAW_MSG_CMD;
  if (process.env.NODE_TEST_CONTEXT && !cmd) return false;
  try {
    execFileSync(cmd || path.join(os.homedir(), '.claude', 'scripts', 'claude-msg'), [process.env.CLAUDE_REDRAW_TO || 'claudebot-discord:0.0', '-'],
      { input: 'claude-redraw (automated, kosmos#10779): ' + text + '\n', timeout: 120000, stdio: ['pipe', 'ignore', 'inherit'] });
    return true;
  } catch { return false; }
}

const log = (...a) => console.log(new Date().toISOString(), ...a);

/** One turn of the job. Everything that can fail ends in a line that says so. */
async function tick({ now = Date.now(), lookFn = look, runFn = runVersion, sayFn = say } = {}) {
  const state = readState();
  state.lastTick = now;
  // What could not be said before is said first, so a message is late and never lost.
  const tell = (text) => { if (!sayFn(text)) (state.unsaid = state.unsaid || []).push(text); };
  const waiting = state.unsaid || [];
  delete state.unsaid;
  for (const t of waiting) tell(t);
  let out;
  try { out = await lookFn(); } catch (e) {
    state.firstTick = state.firstTick || now;
    const since = state.lastLook || state.firstTick;
    log('could not look:', e.message);
    if (now - since >= BLIND && now - (state.blindSaid || 0) >= BLIND) {
      tell(`COULD NOT LOOK for ${Math.floor((now - since) / HOUR)} hours, so a new Claude Code may be out that nobody has checked. Last reason: ${e.message}`);
      state.blindSaid = now;
    }
    writeState(state);
    return 2;
  }
  state.lastLook = now;
  delete state.blindSaid;
  state.out = out;
  let code = 0;
  for (const v of toRun(out, state)) {
    const rec = state.versions[v] = state.versions[v] || {};
    const where = out.installer === v ? 'the installer already serves it' : 'the installer still serves ' + out.installer;
    if (rec.tries >= TRIES && now - rec.tried < HOUR) { code = 2; continue; }
    rec.tries = (rec.tries || 0) + 1;
    rec.tried = now;
    writeState(state);              // a run that dies half way has still been tried
    let why = null;
    let run = null;
    try { run = await runFn(v); } catch (e) { why = e.message; }
    if (run && run.result === 'read') {
      keep(run, state);
      Object.assign(rec, { result: 'read', at: now });
      delete rec.said;
      log(`${v}: all ${run.screens.length} screens read (${where})`);
    } else if (run && run.result === 'unread') {
      keep(run, state);
      tell(messageFor(run, where));
      Object.assign(rec, { result: 'unread', at: now, bad: run.screens.filter((r) => r.bad.length).map((r) => `${r.id}-${r.width}`) });
      log(`${v}: NOT READ: ${rec.bad.join(', ')}`);
      code = code || 1;
    } else {
      if (run) keep(run, state);
      log(`${v}: ${run ? 'a screen never came' : 'could not run: ' + why} (try ${rec.tries})`);
      if (rec.tries >= TRIES && now - (rec.said || 0) >= AGAIN) {
        tell(run ? messageFor(run, where) : `COULD NOT RUN Claude Code ${v} (${where}) in ${rec.tries} tries, so nobody knows yet whether Kosmos reads its screens. This is not a pass. Reason: ${why}`);
        rec.said = now;
      }
      code = 2;
    }
    writeState(state);
  }
  writeState(state);
  return code;
}

/** For another job. A watch that stopped, or that looks and never succeeds, must not read as "nothing new". */
function alive(now = Date.now()) {
  const s = readState();
  if (!s.lastTick) return 'the Claude Code screen watch has never run';
  if (now - s.lastTick > STALE) return `the Claude Code screen watch stopped: its last turn was ${Math.floor((now - s.lastTick) / HOUR)} hours ago`;
  if (s.lastTick - (s.lastLook || 0) > BLIND + STALE) return 'the Claude Code screen watch runs but has not been able to look for over a day';
  return null;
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
    '  <key>EnvironmentVariables</key><dict><key>PATH</key>' + s('/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin') + '</dict>',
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
  if (argv[0] === '--check-alive') { const p = alive(); if (p) { console.log(p); say(p); return 1; } return 0; }
  if (argv[0] === '--run') {
    const i = argv.indexOf('--binary');
    const run = await runVersion(argv[1], { binary: i > 0 ? argv[i + 1] : null });
    const state = readState();
    keep(run, state);
    for (const r of run.screens) console.log(`${r.came ? (r.bad.length ? 'NOT READ' : 'reads   ') : 'NO SCREEN'}  ${String(r.width).padStart(3)}  ${r.title}${r.pressed ? `; pressed ${r.pressed.key}: ${r.pressed.ok ? 'right' : 'WRONG'}` : ''}${r.why ? '; ' + r.why : ''}`);
    if (run.result !== 'read') console.log('\n' + messageFor(run, 'run by hand'));
    state.versions[run.version] = { ...state.versions[run.version], result: run.result === 'incomplete' ? undefined : run.result, at: Date.now() };
    writeState(state);
    return run.result === 'read' ? 0 : run.result === 'unread' ? 1 : 2;
  }
  if (argv.length) { console.error('usage: node tools/claude-redraw.js [--run <version> | --check-alive | --plist | --install]'); return 2; }
  return tick();
}

if (require.main === module) {
  main(process.argv.slice(2)).then((c) => { process.exitCode = c; }, (e) => { console.error('claude-redraw: could not run: ' + e.message); process.exitCode = 2; });
}

module.exports = { look, toRun, download, judge, controls, keep, messageFor, sideBySide, runVersion, tick, alive, plist, install, readState, writeState, fixtureName, tidy, WIDTHS };
