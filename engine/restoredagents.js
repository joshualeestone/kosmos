'use strict';
/**
 * kosmos#10783: the agents a restore brought into THIS Kosmos, as the Agents page lists and starts them.
 *
 * A restored Kosmos holds its agents' folders and no record of them, so the board drew "No agents yet". Nothing starts by
 * itself: restoreworld lists the folders (its contract is the comment above listRestoredAgents), and this starts ONE, when
 * the person presses Start on it and accepts what runs then.
 *
 *   list(opts)          { restored: false } in an ordinary Kosmos (nothing is read), else
 *                       { restored: true, agents: [{ key, label, runs, because, providers }], shared: [{ label, runs }],
 *                         more, because }
 *                       `key` is the agent's name when it can be started and null when it cannot. An agent that has a
 *                       record here already (started before, or made here since) is left out. Never a raw folder name
 *                       or a path: only a name create.js accepts is sent as it is.
 *   start(key, opts)    opts.accepted: the `sign` of what the person was shown. Listed again first, so what is accepted is
 *                       what is there now; a difference answers { ok: false, changed: true }.
 *                       { ok: true, name, displayName, started, unknownLastRun? } or { ok: false, because }
 *   sign(agent, shared) the accepted words as one string: what runs for this agent, and what is shared by all
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const MORE = 'This restore holds more than could be checked, so none of its agents can be started here.';

/* The world this board serves, and the folder its registry is in. Null outside one, where nothing can have been restored:
   a restore always makes a Kosmos of its own. */
function here(deps = {}) {
  if (deps.here) return deps.here();
  const worldenv = require('./worldenv');
  const worlds = require('./worlds');
  const id = worldenv.bootedWorld();
  const base = worldenv.bootedBaseDir();
  if (!base || !id || id === worlds.DEFAULT_ID) return null;
  return { base, world: { id } };
}

function isHere(deps = {}) {
  try {
    const w = here(deps);
    return !!w && require('./restoreworld').isRestoredWorld(w.base, w.world) === true;
  } catch { return false; }
}

function sign(agent, shared) {
  return crypto.createHash('sha256').update(JSON.stringify([agent.runs || [], (shared || []).map((s) => [s.label, s.runs || []])])).digest('hex').slice(0, 32);
}

/* Which providers can run an agent with this instructions file. One file can be several providers' (AGENTS.md), and a
   backup does not say which it was, so the person picks; a provider this computer has switched off is not offered. */
function providersFor(brief, deps = {}) {
  const create = deps.create || require('./create');
  const out = [];
  for (const [id, name] of [['anthropic', 'Claude'], ['openai', 'OpenAI'], ['google', 'Gemini'], ['xai', 'Grok'], ['antigravity', 'Antigravity'], ['meta', 'Meta Muse']]) {
    const runner = create.providerRunner(id);
    if (create.briefFilename(runner) !== brief) continue;
    if (runner === 'antigravity' && !create.antigravityEnabled()) continue;
    if (runner === 'muse' && !(create.museEnabled() && require('./musestatus').installed().installed)) continue;
    out.push({ id, name });
  }
  return out;
}

/* An agent Kosmos has a record of here is on the board already. A record that cannot be read counts as one: offering a
   second start is the worse mistake. */
function known(name) {
  const create = require('./create');
  const store = require('./store');
  try { if (create.jobPresence(name) !== 'no') return true; } catch { return true; }
  try { const p = store.readProfile(name); return !!(p && Object.keys(p).length); } catch { return true; }
}

/* The other computer's setup guide came back as a folder too. This Kosmos makes its own, so it is not offered. Its marker
   is written only by the seed (setup-assistant.js GUIDE_MARKER); a backup that forges one only hides its own agent. */
function isGuide(a) {
  try { return fs.lstatSync(path.join(a.dir, require('./setup-assistant').GUIDE_MARKER)).isFile(); } catch { return false; }
}

/* What the listing found, in words for the person. Two of its lines are not for them as they stand:
   - "CLAUDE.md imports" is said of any @word in the instructions, and the ones Kosmos writes itself say "@-name them" and
     "@all", so every agent would carry a warning that means nothing. An @word loads a file only when that file is there,
     so it is looked up: with none there the line goes, otherwise it names the files.
   - a bare folder or file name says nothing of what it does. */
const MEANS = Object.freeze({ '.claude': 'its Claude settings, which can hold commands that run by themselves', '.mcp.json': 'tools it connects to when it starts',
  '.codex': 'its Codex settings, which can hold commands that run by themselves', '.gemini': 'its Gemini settings, which can hold commands that run by themselves',
  '.grok': 'its Grok settings, which can hold commands that run by themselves' });
const IMPORTS = / imports$/;
const FILES_SHOWN = 5;
function loaded(dir, brief) {   // the files its @words name that are there; null when that could not be told
  let text;
  try { text = fs.readFileSync(path.join(dir, brief), 'utf8'); } catch { return null; }
  if (text.length > 1024 * 1024) return null;
  const found = new Set();
  for (const m of text.matchAll(/@([^\s@]+)/gu)) {
    let word = m[1];
    if (word.includes('\\')) return null;   // an escaped space: the name goes on past this word
    /* The word as written, then without what may only be the sentence's: "@notes.md," or "(@notes.md)". */
    for (let n = 0; word && n < 40; n++) {
      const at = word.startsWith('~/') ? path.join(require('node:os').homedir(), word.slice(2)) : path.resolve(dir, word);
      let there = false;
      try { fs.lstatSync(at); there = true; } catch (e) { there = !(e && (e.code === 'ENOENT' || e.code === 'ENOTDIR' || e.code === 'ENAMETOOLONG')); }
      if (there) { found.add(word); break; }
      const shorter = word.replace(/[^\p{L}\p{N}]$/u, '');
      if (shorter === word) break;
      word = shorter;
    }
    if (found.size > FILES_SHOWN) break;
  }
  return [...found];
}
function wordsFor(runs, dir) {
  const clean = (t) => Array.from(t.replace(/[\p{C}\p{Z}]+/gu, ' ')).slice(0, 80).join('');
  const out = [];
  for (const line of runs || []) {
    if (IMPORTS.test(line)) {
      const brief = line.replace(IMPORTS, '');
      const files = dir ? loaded(dir, brief) : null;
      if (files && !files.length) continue;
      out.push(files ? `its instructions (${brief}) load ${files.slice(0, FILES_SHOWN).map(clean).join(', ')}${files.length > FILES_SHOWN ? ' and more' : ''}` : `its instructions (${brief}) may load other files`);
    } else out.push(Object.hasOwn(MEANS, line) ? `${line}: ${MEANS[line]}` : line);
  }
  return out;
}

async function read(deps) {
  const w = here(deps);
  const rw = require('./restoreworld');
  const restoreDir = path.join(require('./worlds').worldBaseDir(w.base, w.world), rw.RESTORE_DIR);
  let dir = null;
  try { if (fs.lstatSync(restoreDir).isDirectory()) dir = restoreDir; } catch { dir = null; }
  return (deps.listing || rw.listRestoredAgentsInChild)({ base: w.base, world: w.world, ...(dir ? { restoreDir: dir } : {}) });
}

async function list(deps = {}) {
  if (!isHere(deps)) return { restored: false };
  const got = await read(deps);
  if (got.because) return { restored: true, agents: [], shared: [], more: true, because: got.because };
  const isKnown = deps.known || known;
  const shared = got.shared.map((s) => ({ label: s.label, runs: wordsFor(s.runs) }));
  const agents = [];
  for (const a of got.agents) {
    if (a.name && isKnown(a.name)) continue;
    if (isGuide(a)) continue;
    const providers = a.because ? [] : providersFor(a.brief, deps);
    const because = a.because || (got.more ? MORE : null) || (providers.length ? null : 'no provider on this computer can run it');
    const mine = { key: because ? null : a.name, label: a.label, runs: wordsFor(a.runs, a.dir), because, providers: because ? [] : providers };
    agents.push(because ? mine : { ...mine, sign: sign(mine, shared) });
  }
  return { restored: true, agents, shared, more: got.more === true, because: got.more ? MORE : null };
}

/* Its earlier rooms: the restored list of rooms names its members, so it is told at birth which it is in. */
function roomsOf(name) {
  try {
    return require('./projects').readAll().filter((p) => (p.agents || []).includes(name)).map((p) => p.id);
  } catch { return []; }
}

const starting = new Set();
async function start(key, opts = {}, deps = {}) {
  const refuse = (because, more) => ({ ok: false, because, ...(more || {}) });
  if (!isHere(deps)) return refuse('This Kosmos was not made by a restore.');
  if (typeof key !== 'string' || !key) return refuse('That is not an agent on this list.');
  if (starting.has(key)) return refuse('It is already being started.');
  starting.add(key);
  try {
    const now = await list(deps);
    if (now.because) return refuse(now.because);
    const a = now.agents.find((r) => r.key === key);
    if (!a) return refuse('It is not on the list any more. It may have been started already.', { changed: true });
    if (opts.accepted !== a.sign) return refuse('What runs when it starts has changed since you looked. Look again, then start it.', { changed: true });
    const provider = opts.provider ? String(opts.provider) : a.providers.length === 1 ? a.providers[0].id : '';
    if (!a.providers.some((p) => p.id === provider)) return refuse('Choose what it runs on first.');
    /* Asked before anything is written, as making an agent does (#1903): an agent started on a dead sign-in would sit
       on the board unable to answer. */
    try {
      const live = await (deps.connectable || require('./create').accountConnectable)({ provider });
      if (live && live.ok === false) return refuse(live.because, { signin: true });
    } catch { /* a check that fails is no reason to refuse */ }
    const dir = (deps.workerDir || require('./create').workerDir)(key);
    const out = (deps.connect || require('./discover').connect)(dir, { name: key, provider, projects: roomsOf(key) });
    if (!out.ok) return refuse(out.because, out.otherJob ? { otherJob: true } : {});
    return { ok: true, name: out.name, displayName: out.displayName, started: out.started === true, ...(out.unknownLastRun ? { unknownLastRun: out.unknownLastRun } : {}) };
  } finally { starting.delete(key); }
}

module.exports = { list, start, sign, isHere, providersFor, MORE };
